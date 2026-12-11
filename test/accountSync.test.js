import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createAccountApi } from '../server/accountApi.js';
import { BACKUP_KEY } from '../server/backupApi.js';
import { emptyLibrary, importLibrary, mergeLibraryChanges } from '../src/data/personalLibrary.js';

const origin = 'https://sutta.example';
const owner = { id: 'google-owner', email: 'owner@example.com' };
const other = { id: 'google-other', email: 'other@example.com' };
const doc = (id, title = id) => ({ id, title, annotations: { a: { word: 'a', note: title } } });

function mockRedis(fixture) {
  const contents = new Map([[BACKUP_KEY, JSON.stringify(fixture)]]);
  return ({ body }) => {
    const [name, key, ...args] = JSON.parse(body);
    let result;
    if (name === 'SET') {
      const [value, mode] = args;
      if (mode !== 'NX' || !contents.has(key)) {
        contents.set(key, value);
        result = 'OK';
      }
    } else if (name === 'GET' || name === 'GETDEL') {
      result = contents.get(key);
      if (name === 'GETDEL') contents.delete(key);
    } else if (name === 'MGET') {
      result = [key, ...args].map(item => contents.get(item) ?? null);
    } else if (name === 'DEL') {
      result = Number(contents.delete(key));
    } else if (name === 'EVAL') {
      const [count, redisKey] = args;
      const [revision, value, , newCount] = args.slice(1 + count);
      const current = JSON.parse(contents.get(redisKey) || 'null');
      result = Number((current?.revision || 0) === revision);
      if (result && args.slice(2, 2 + newCount).some(chunk => !contents.has(chunk))) result = -1;
      if (result === 1) contents.set(redisKey, value);
    } else {
      throw new Error('Unexpected Redis command: ' + name);
    }
    return Response.json({ result: result ?? null });
  };
}

async function withApi(context, ownerEmail = owner.email) {
  const originalFetch = globalThis.fetch;
  const legacy = [{ ...doc('original'), scrollPosition: 519 }];
  const redis = mockRedis(legacy);
  globalThis.fetch = (url, options) => url === 'https://redis.example'
    ? Promise.resolve(redis(options)) : originalFetch(url, options);
  const server = createServer(createAccountApi({
    SUTTA_APP_ORIGIN: origin, GOOGLE_CLIENT_ID: 'fake-client', GOOGLE_CLIENT_SECRET: 'fake-secret',
    UPSTASH_REDIS_REST_URL: 'https://redis.example', UPSTASH_REDIS_REST_TOKEN: 'redis-token',
    SUTTA_OWNER_GOOGLE_EMAIL: ownerEmail, SUTTA_BACKUP_KEY: 'backup-key',
  }, {
    verifyGoogle(code) {
      assert.ok([owner.id, other.id].includes(code));
      return code === owner.id ? owner : other;
    },
  }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const endpoint = 'http://127.0.0.1:' + server.address().port;
  const request = (path, options = {}) => fetch(endpoint + path, { ...options, redirect: 'manual' });

  async function signIn(account) {
    const start = await request('/api/auth/google?from=%23%2Fsettings');
    const state = new URL(start.headers.get('location')).searchParams.get('state');
    const flowCookie = start.headers.getSetCookie()[0].split(';')[0];
    assert.match(start.headers.getSetCookie()[0], /HttpOnly; SameSite=Lax; .*; Secure/);
    const callback = '/api/auth/google/callback?state=' + state + '&code=' + account.id;
    const denied = await request(callback, { headers: { Cookie: 'sutta-oauth=another-session' } });
    assert.equal(denied.headers.get('location'), origin + '/?login=failed');
    const valid = await request(callback, { headers: { Cookie: flowCookie } });
    assert.equal(valid.headers.get('location'), origin + '/#/settings');
    const session = valid.headers.getSetCookie().find(cookie => cookie.startsWith('sutta-session=')).split(';')[0];
    const replay = await request(callback, { headers: { Cookie: flowCookie } });
    assert.equal(replay.headers.get('location'), origin + '/?login=failed');
    return { Cookie: session, 'X-Sutta-Account': account.id, Origin: origin };
  }

  try {
    await context(request, signIn);
  } finally {
    await new Promise(resolve => server.close(resolve));
    globalThis.fetch = originalFetch;
  }
}

test('owner receives the old library once and each Google session sees only its own data', async () => {
  await withApi(async (request, signIn) => {
    assert.equal((await request('/api/me/library')).status, 401);
    const otherHeaders = await signIn(other);
    assert.equal((await (await request('/api/me/library', { headers: otherHeaders })).json()).revision, 0);
    const ownerHeaders = await signIn(owner);
    const record = await (await request('/api/me/library', { headers: ownerHeaders })).json();
    assert.equal(record.revision, 1);
    assert.equal(record.library.documents[0].annotations.a.note, 'original');
    assert.equal(record.library.positions.original, 519);
    assert.equal((await request('/api/me/library', {
      headers: { ...otherHeaders, 'X-Sutta-Account': owner.id },
    })).status, 401);

    const write = headers => request('/api/me/library', {
      method: 'PUT', headers: { ...ownerHeaders, 'Content-Type': 'application/json', 'If-Match': '"1"', ...headers },
      body: JSON.stringify({
        ...record.library, documents: [...record.library.documents, doc('new')],
        preferences: { theme: 'sepia', backupKey: 'not a preference' },
      }),
    });
    assert.equal((await write({ Origin: 'https://elsewhere.example' })).status, 403);
    const outcomes = await Promise.all([write(), write()]);
    assert.deepEqual(outcomes.map(response => response.status).sort(), [200, 412]);

    const nextDevice = await signIn(owner);
    const library = await (await request('/api/me/library', { headers: nextDevice })).json();
    assert.equal(library.revision, 2);
    assert.deepEqual(library.library.documents.map(item => item.id), ['original', 'new']);
    assert.deepEqual(library.library.preferences, { theme: 'sepia' });

    assert.equal((await request('/api/auth/logout', { method: 'POST', headers: nextDevice })).status, 200);
    assert.equal((await request('/api/me/library', { headers: nextDevice })).status, 401);
  });
});

test('legacy claim requires an existing backup key and is tied to one Google account', async () => {
  await withApi(async (request, signIn) => {
    const first = await signIn(other);
    const headers = await signIn(owner);
    const claim = async (identity, key) => (await request('/api/me/library', {
      method: 'POST', headers: { ...identity, Authorization: 'Bearer ' + key },
    })).json();
    assert.equal((await claim(first, 'wrong')).revision, 0);
    assert.equal((await claim(headers, 'backup-key')).trustedLocal, true);
    assert.equal((await claim(first, 'backup-key')).revision, 0);
  }, '');
});

test('imports keep local and cloud edits, and concurrent independent changes merge', () => {
  const common = { ...emptyLibrary, documents: [doc('a'), doc('b')] };
  const local = { ...common, documents: [doc('a', 'local'), doc('b')] };
  const remote = { ...common, documents: [doc('a'), doc('b', 'cloud')] };
  const merged = mergeLibraryChanges(common, local, remote);
  assert.deepEqual(merged.documents.map(item => item.title), ['local', 'cloud']);
  const overlapping = { ...remote, documents: [doc('a', 'competing'), doc('b')] };
  assert.equal(mergeLibraryChanges(common, local, overlapping), null);
  assert.equal(mergeLibraryChanges(common, local, overlapping, 'remote').documents[0].title, 'competing');
  const imported = importLibrary(local, overlapping, () => 'copy');
  assert.deepEqual(imported.documents.map(item => [item.id, item.title]), [
    ['a', 'local'], ['b', 'b'], ['copy', 'competing (bản nhập)'],
  ]);
});

test('a library larger than Redis request limits syncs on a second device and can be shrunk', async () => {
  await withApi(async (request, signIn) => {
    const first = await signIn(other);
    const second = await signIn(other);
    const summaryContent = 'Kinh 🪷 '.repeat(1_200_000);
    const write = (headers, revision, documents) => request('/api/me/library', {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json', 'If-Match': `"${revision}"` },
      body: JSON.stringify({ ...emptyLibrary, documents }),
    });
    assert.ok(Buffer.byteLength(summaryContent) > 10_000_000);
    const saved = await write(first, 0, [{ ...doc('large'), summaryContent }]);
    assert.equal(saved.status, 200);
    const received = await (await request('/api/me/library', { headers: second })).json();
    assert.equal(received.library.documents[0].summaryContent, summaryContent);
    assert.equal((await write(second, 0, [doc('stale')])).status, 412);
    assert.equal((await write(second, 1, [doc('small')])).status, 200);
    const shrunk = await (await request('/api/me/library', { headers: first })).json();
    assert.equal(shrunk.library.documents[0].id, 'small');
  });
});

test('a library over 24 MiB publishes only after every batch is stored', async () => {
  await withApi(async (request, signIn) => {
    const first = await signIn(other);
    const second = await signIn(other);
    const path = '/api/me/library';
    const upload = path + '?upload=712b6b2c-f40f-4418-b246-01d34609670e';
    const payload = '0123456789'.repeat(1_000_000);
    const docs = ['a', 'b', 'c'].map(id => ({ ...doc(id), summaryContent: payload }));
    const headers = { ...first, 'Content-Type': 'application/json', 'If-Match': '"0"' };
    assert.equal((await request(path, {
      headers, method: 'PUT', body: JSON.stringify({ ...emptyLibrary, documents: docs }),
    })).status, 413);
    const stagePart = index => request(upload + '&part=' + index, {
      headers, method: 'PUT', body: JSON.stringify({ documents: [docs[index]] }),
    });
    const publish = () => request(upload, {
      headers, method: 'POST', body: JSON.stringify({ ...emptyLibrary, parts: docs.length }),
    });
    assert.equal((await stagePart(0)).status, 200);
    assert.equal((await publish()).status, 409);
    const before = await (await request(path + '?paged=1', { headers: second })).json();
    assert.equal(before.revision, 0);
    assert.equal((await stagePart(1)).status, 200);
    assert.equal((await stagePart(2)).status, 200);
    assert.equal((await publish()).status, 200);
    const manifest = await (await request(path + '?paged=1', { headers: second })).json();
    assert.equal(manifest.revision, 1);
    assert.equal(manifest.parts, 3);
    assert.equal((await request(path, { headers: second })).status, 426);
    for (let part = 0; part < manifest.parts; part += 1) {
      const received = await (await request(path + '?revision=1&part=' + part, { headers: second })).json();
      assert.deepEqual(received.documents, [docs[part]]);
    }
    assert.equal((await request(path + '?paged=1', {
      headers: { ...second, 'If-None-Match': '"1"' },
    })).status, 304);
  });
});
