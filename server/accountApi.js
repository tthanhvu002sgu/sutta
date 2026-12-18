import { createHash, randomBytes } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { ApiError, createSuttaApi, hasBearerKey, json, readJson } from './suttaApi.js';
import { BACKUP_KEY } from './backupApi.js';
import { createRedisCommand, createRedisStore, RedisCommandError } from './suttaStore.js';
import { createAccountLibraryStore, MAX_LIBRARY_BYTES } from './accountLibraryStore.js';
import { isSuttaBackup } from '../src/data/backupFormat.js';
import { emptyLibrary, importLibrary, normalizeLibrary } from '../src/data/personalLibrary.js';

const FLOW_SECONDS = 600;
const SESSION_SECONDS = 30 * 24 * 60 * 60;
const FLOW_COOKIE = 'sutta-oauth';
const SESSION_COOKIE = 'sutta-session';
const OWNER_KEY = 'sutta:legacy-owner:v1';
const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const randomToken = () => randomBytes(32).toString('base64url');
const hash = value => createHash('sha256').update(value).digest('base64url');
const sessionKey = token => 'sutta:session:v1:' + hash(token);
const flowKey = token => 'sutta:oauth:v1:' + hash(token);
const libraryKey = subject => 'sutta:user-library:v1:' + hash(subject);
const validToken = token => /^[\w-]{43}$/.test(token || '');
const MAX_BATCHES = 128;
const batchKey = (key, upload, part) => `${key}:batch:${upload}:${part}`;

function cookie(req, name) {
  return (req.headers.cookie || '').split(';').map(part => part.trim())
    .find(part => part.startsWith(name + '='))?.slice(name.length + 1);
}

function setCookie(res, name, value, seconds, secure) {
  const existing = res.getHeader('Set-Cookie') || [];
  res.setHeader('Set-Cookie', [...existing,
    `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure ? '; Secure' : ''}`,
  ]);
}

function redirect(res, target) {
  res.statusCode = 303;
  res.setHeader('Location', target);
  res.end();
}

function routeHash(value) {
  return value?.startsWith('#/') && value.length <= 2000 ? new URL(value, 'https://sutta.invalid').hash : '';
}

async function googleAccount(code, flow, config) {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      code, code_verifier: flow.verifier, client_id: config.clientId, client_secret: config.clientSecret,
      grant_type: 'authorization_code', redirect_uri: config.callback,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new ApiError(401, 'Google từ chối yêu cầu đăng nhập.');
  const { id_token: idToken } = await response.json();
  const { payload } = await jwtVerify(idToken, googleKeys, {
    audience: config.clientId, issuer: ['https://accounts.google.com', 'accounts.google.com'],
    algorithms: ['RS256'], requiredClaims: ['sub', 'iat', 'exp', 'nonce'],
  });
  if (payload.nonce !== flow.nonce || payload.email_verified !== true ||
      !payload.sub || typeof payload.email !== 'string' ||
      (payload.azp && payload.azp !== config.clientId)) {
    throw new ApiError(401, 'Không xác minh được tài khoản Google.');
  }
  return { id: payload.sub, email: payload.email };
}

function loadOrigin(value) {
  try {
    const url = new URL(value);
    if (url.origin !== value) return null;
    if (url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) return url;
  } catch {
    return null;
  }
  return null;
}

export function createAccountApi(env, { verifyGoogle = googleAccount, publicStore } = {}) {
  const {
    GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret, SUTTA_APP_ORIGIN: appOrigin,
    UPSTASH_REDIS_REST_URL: redisUrl, UPSTASH_REDIS_REST_TOKEN: redisToken, SUTTA_BACKUP_KEY: backupKey,
  } = env;
  const ownerEmail = env.SUTTA_OWNER_GOOGLE_EMAIL?.trim().toLowerCase();
  const origin = loadOrigin(appOrigin);
  const secure = origin?.protocol === 'https:';
  const callback = origin && new URL('/api/auth/google/callback', origin).href;
  const command = redisUrl && redisToken ? createRedisCommand(redisUrl, redisToken) : null;
  const store = createAccountLibraryStore(command);
  const enabled = Boolean(clientId && clientSecret && callback && command);

  const readSession = async token =>
    validToken(token) ? JSON.parse(await command('GET', sessionKey(token))) : null;

  async function isOwner(account, legacyAuthorization) {
    const bound = await command('GET', OWNER_KEY);
    if (bound) return bound === account.id;
    const matchesEmail = ownerEmail && account.email.toLowerCase() === ownerEmail;
    const provesLegacyAccess = !ownerEmail && backupKey && hasBearerKey(legacyAuthorization, backupKey);
    if (!matchesEmail && !provesLegacyAccess) return false;
    return await command('SET', OWNER_KEY, account.id, 'NX') === 'OK' ||
      await command('GET', OWNER_KEY) === account.id;
  }

  async function readLibrary(account, owner, positionsOnly) {
    const key = libraryKey(account.id);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const stored = positionsOnly ? await store.readForPositions(key) : await store.read(key, false);
      const current = stored ||
        { revision: 0, library: emptyLibrary, legacyImported: false };
      if (!owner || current.legacyImported) return current;
      const backup = JSON.parse(await command('GET', BACKUP_KEY));
      if (!isSuttaBackup(backup)) return current;
      const source = current.library && !current.batches ? current : await store.read(key);
      if (source.revision !== current.revision) continue;
      const merged = importLibrary(source.library, { ...emptyLibrary, documents: backup }, randomToken);
      const next = { revision: source.revision + 1, legacyImported: true, library: merged };
      if (await store.save(key, next, source)) return store.read(key, false);
    }
    throw new ApiError(503, 'Thư viện đang được cập nhật. Vui lòng thử lại.');
  }

  return async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      if (req.method === 'GET' && path === '/api/auth/session' && !enabled) {
        return json(res, 200, { enabled, account: null });
      }
      if (!enabled) throw new ApiError(503, 'Đăng nhập Google chưa được cấu hình.');
      if (req.method !== 'GET' && req.headers.origin !== origin.origin) {
        throw new ApiError(403, 'Yêu cầu phải được gửi từ ứng dụng Sutta.');
      }
      const token = cookie(req, SESSION_COOKIE);

      if (req.method === 'GET' && path === '/api/auth/google') {
        const state = randomToken();
        const flow = { nonce: randomToken(), verifier: randomToken(), returnHash: routeHash(url.searchParams.get('from')) };
        await command('SET', flowKey(state), JSON.stringify(flow), 'EX', FLOW_SECONDS);
        setCookie(res, FLOW_COOKIE, state, FLOW_SECONDS, secure);
        const authorize = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        authorize.search = new URLSearchParams({
          client_id: clientId, redirect_uri: callback, response_type: 'code', scope: 'openid email',
          state, nonce: flow.nonce, code_challenge: hash(flow.verifier), code_challenge_method: 'S256',
          prompt: 'select_account',
        });
        return redirect(res, authorize.href);
      }

      if (req.method === 'GET' && path === '/api/auth/google/callback') {
        const state = url.searchParams.get('state');
        let returnHash = '';
        try {
          if (!validToken(state) || state !== cookie(req, FLOW_COOKIE)) throw new ApiError(401, 'Phiên đăng nhập đã hết hạn.');
          setCookie(res, FLOW_COOKIE, '', 0, secure);
          const flow = JSON.parse(await command('GETDEL', flowKey(state)));
          const code = url.searchParams.get('code');
          returnHash = flow?.returnHash || '';
          if (!flow || !code || url.searchParams.has('error')) throw new ApiError(401, 'Đăng nhập chưa hoàn tất.');
          const account = await verifyGoogle(code, flow, { clientId, clientSecret, callback });
          const next = randomToken();
          if (validToken(token)) await command('DEL', sessionKey(token));
          if (await command('SET', sessionKey(next), JSON.stringify(account), 'EX', SESSION_SECONDS) !== 'OK') {
            throw new Error('Session write failed');
          }
          setCookie(res, SESSION_COOKIE, next, SESSION_SECONDS, secure);
          return redirect(res, origin.origin + '/' + returnHash);
        } catch {
          return redirect(res, origin.origin + '/?login=failed' + returnHash);
        }
      }

      const account = await readSession(token);
      if (req.method === 'GET' && path === '/api/auth/session') {
        return json(res, 200, { enabled, account });
      }
      if (!account || req.headers['x-sutta-account'] !== account.id) {
        throw new ApiError(401, 'Phiên đăng nhập đã thay đổi. Vui lòng đăng nhập lại.');
      }
      if (path === '/api/me/publish' && ['POST', 'PATCH'].includes(req.method)) {
        if (!await isOwner(account)) throw new ApiError(403, 'Chỉ chủ thư viện mới có thể công bố bài.');
        const store = publicStore ?? createRedisStore(redisUrl, redisToken);
        const id = url.searchParams.get('id') ?? undefined;
        return createSuttaApi({ store, ownerAuthorized: true })(req, res, id);
      }
      if (req.method === 'POST' && path === '/api/auth/logout') {
        await command('DEL', sessionKey(token));
        setCookie(res, SESSION_COOKIE, '', 0, secure);
        return json(res, 200, { enabled, account: null });
      }
      if (path === '/api/me/library' && ['GET', 'PUT', 'POST'].includes(req.method)) {
        const key = libraryKey(account.id);
        const upload = url.searchParams.get('upload');
        const part = url.searchParams.get('part');
        const paged = url.searchParams.get('paged') === '1';
        const positionsOnly = req.method === 'PUT' && upload === null && part === null &&
          url.searchParams.get('positions') === '1';
        if (upload !== null && !/^[a-f0-9-]{36}$/.test(upload)) throw new ApiError(400, 'Mã tải lên không hợp lệ.');
        if (part !== null && !/^\d{1,3}$/.test(part)) throw new ApiError(400, 'Phần thư viện không hợp lệ.');
        if (req.method === 'PUT' && upload && part !== null) {
          if (Number(part) >= MAX_BATCHES) throw new ApiError(400, 'Phần thư viện không hợp lệ.');
          const documents = (await readJson(req, MAX_LIBRARY_BYTES))?.documents;
          if (!isSuttaBackup(documents) || !documents.length) throw new ApiError(400, 'Bài kinh tải lên không đúng định dạng.');
          await store.stageBatch(batchKey(key, upload, Number(part)), documents);
          return json(res, 200, { part: Number(part) });
        }
        if (req.method === 'GET' && part !== null) {
          const record = await store.read(key, false);
          if (!record || String(record.revision) !== url.searchParams.get('revision')) {
            throw new ApiError(412, 'Thư viện đã thay đổi trong khi đang tải.');
          }
          const path = record.batches?.[Number(part)];
          if (!path) throw new ApiError(404, 'Không tìm thấy phần thư viện.');
          const batch = await store.readBatch(path);
          if (!batch) throw new Error('Library batch missing');
          return json(res, 200, batch.library);
        }
        const publishing = req.method === 'POST' && upload;
        const provingLegacy = req.method === 'POST' && !publishing;
        const owner = await isOwner(account, provingLegacy ? req.headers.authorization : undefined);
        const trustedLocal = Boolean(provingLegacy && owner && backupKey &&
          hasBearerKey(req.headers.authorization, backupKey));
        let record = await readLibrary(account, owner, positionsOnly);
        if (req.method !== 'PUT' && !publishing) {
          if (record.batches && !paged) throw new ApiError(426, 'Tải lại Sutta để đọc thư viện đã được chia phần.');
          res.setHeader('ETag', `"${record.revision}"`);
          if (req.method === 'GET' && req.headers['if-none-match'] === `"${record.revision}"`) {
            res.statusCode = 304;
            return res.end();
          }
          if (!record.library) record = await store.readContents(record);
          return json(res, 200, {
            revision: record.revision, library: record.library, trustedLocal,
            ...(paged && record.batches ? { parts: record.batches.length } : {}),
          });
        }
        const ifMatch = req.headers['if-match'];
        if (!ifMatch) throw new ApiError(428, 'Thiếu phiên bản thư viện.');
        if (ifMatch !== `"${record.revision}"`) throw new ApiError(412, 'Thư viện đã thay đổi trên thiết bị khác.');
        const payload = await readJson(req, MAX_LIBRARY_BYTES);
        if (positionsOnly) {
          const changes = payload?.positions;
          if (!changes || typeof changes !== 'object' || Array.isArray(changes) ||
              Object.values(changes).some(value => value !== null && !Number.isFinite(value))) {
            throw new ApiError(400, 'Vị trí đọc không đúng định dạng.');
          }
          const revision = record.revision + 1;
          if (!await store.savePositions(key, revision, changes, record)) {
            throw new ApiError(412, 'Thư viện đã thay đổi trên thiết bị khác.');
          }
          return json(res, 200, { revision });
        }
        const library = normalizeLibrary(payload);
        if (!library) throw new ApiError(400, 'Thư viện không đúng định dạng.');
        const next = { revision: record.revision + 1, legacyImported: record.legacyImported, library };
        let saved;
        if (publishing) {
          if (library.documents.length || !Number.isInteger(payload.parts) || payload.parts < 1 || payload.parts > MAX_BATCHES) {
            throw new ApiError(400, 'Danh sách phần thư viện không hợp lệ.');
          }
          const batches = Array.from({ length: payload.parts }, (_, index) => batchKey(key, upload, index));
          const parts = await store.readBatches(batches);
          if (parts.some(item => !item)) throw new ApiError(409, 'Chưa tải lên đủ các phần của thư viện.');
          const ids = parts.flatMap(item => item.ids);
          if (new Set(ids).size !== ids.length) throw new ApiError(400, 'Có bài kinh trùng trong thư viện.');
          saved = await store.publish(key, next, batches, parts, record);
        } else {
          saved = await store.save(key, next, record);
        }
        if (!saved) {
          throw new ApiError(412, 'Thư viện đã thay đổi trên thiết bị khác.');
        }
        return json(res, 200, { revision: next.revision });
      }
      throw new ApiError(405, 'Phương thức không được hỗ trợ.');
    } catch (error) {
      if (error instanceof ApiError) return json(res, error.status, { error: error.message });
      const requestId = randomToken().slice(0, 12);
      res.setHeader('X-Sutta-Request-Id', requestId);
      const redis = error instanceof RedisCommandError;
      console.error('Sutta account request failed', {
        requestId, method: req.method, route: path === '/api/me/library' ? 'library' : 'auth',
        ...(redis ? { command: error.command, status: error.status, reason: error.reason } : { type: error.name }),
      });
      const message = redis && error.reason === 'quota'
        ? 'Kho Upstash đã đạt giới hạn lưu trữ hoặc lượt truy cập.'
        : 'Máy chủ đồng bộ tạm thời không khả dụng.';
      return json(res, 503, { error: message });
    }
  };
}
