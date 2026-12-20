import { Buffer } from 'node:buffer';
import { createHash, timingSafeEqual } from 'node:crypto';
import { publicSamples } from '../src/data/publicSuttas.js';
import { createRedisStore } from './suttaStore.js';

const samples = new Map(publicSamples.map(record => [record.id, record]));
const idPattern = /^[a-z0-9][a-z0-9-]{0,79}$/;
const maxBodyBytes = 2 * 1024 * 1024;
const fields = { type: 5, title: 240, subtitle: 240, text: 250_000, summary: 100_000, format: 8 };

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function readJson(req, limit = maxBodyBytes) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new ApiError(415, 'Send Content-Type: application/json.');
  }
  if (Number(req.headers['content-length']) > limit) {
    throw new ApiError(413, `JSON body exceeds ${limit / 1024 ** 2} MiB.`);
  }

  let body;
  try {
    body = req.body;
  } catch {
    throw new ApiError(400, 'Malformed JSON.');
  }
  if (body === undefined) {
    const chunks = [];
    let bytes = 0;
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes <= limit) chunks.push(chunk);
    }
    if (bytes > limit) throw new ApiError(413, `JSON body exceeds ${limit / 1024 ** 2} MiB.`);
    body = Buffer.concat(chunks).toString('utf8');
  }

  const raw = Buffer.isBuffer(body) ? body.toString('utf8') : body;
  if (Buffer.byteLength(typeof raw === 'string' ? raw : JSON.stringify(raw)) > limit) {
    throw new ApiError(413, `JSON body exceeds ${limit / 1024 ** 2} MiB.`);
  }
  try {
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    throw new ApiError(400, 'Malformed JSON.');
  }
}

function validate(body, creating) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length === 0) {
    throw new ApiError(400, 'Send a non-empty JSON object.');
  }
  const changes = {};
  for (const [key, value] of Object.entries(body)) {
    if (key === 'id' && creating) {
      if (typeof value !== 'string' || !idPattern.test(value)) throw new ApiError(400, 'Invalid id.');
    } else if (!Object.hasOwn(fields, key)) {
      throw new ApiError(400, `Unknown field: ${key}.`);
    } else if (typeof value !== 'string' || value.length > fields[key]) {
      throw new ApiError(400, `Invalid ${key}. Expected a string up to ${fields[key]} characters.`);
    } else if ((key === 'title' || key === 'text') && !value.trim()) {
      throw new ApiError(400, `${key} cannot be empty.`);
    } else if (key === 'type' && !['sutta', 'docs'].includes(value)) {
      throw new ApiError(400, 'type must be sutta or docs.');
    } else if (key === 'format' && !['markdown', 'plain'].includes(value)) {
      throw new ApiError(400, 'format must be markdown or plain.');
    }
    changes[key] = ['title', 'subtitle'].includes(key) ? value.trim() : value;
  }
  if (creating && (!changes.id || !changes.title || !changes.text)) {
    throw new ApiError(400, 'id, title and text are required.');
  }
  return changes;
}

function etag(record) {
  return `"${record.revision}"`;
}

export function hasBearerKey(header, key) {
  const value = /^Bearer (.+)$/i.exec(header || '')?.[1];
  const digest = input => createHash('sha256').update(input).digest();
  return value && timingSafeEqual(digest(value), digest(key));
}

export function json(res, status, value) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(value));
}

export function createSuttaApi({ key, store, ownerAuthorized = false }) {
  return async function handle(req, res, id) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, If-Match');
    res.setHeader('Access-Control-Expose-Headers', 'ETag, Location');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    try {
      if (id !== undefined && (typeof id !== 'string' || !idPattern.test(id))) {
        throw new ApiError(404, 'Sutta not found.');
      }
      const allowed = id ? 'GET, PATCH, OPTIONS' : 'GET, POST, OPTIONS';
      res.setHeader('Access-Control-Allow-Methods', allowed);
      if (req.method === 'OPTIONS') {
        res.statusCode = 204;
        return res.end();
      }
      if (req.method === 'GET') {
        if (id) {
          const record = (await store?.get(id)) || samples.get(id);
          if (!record) throw new ApiError(404, 'Sutta not found.');
          res.setHeader('ETag', etag(record));
          return json(res, 200, { type: 'sutta', ...record });
        }
        const records = new Map(samples);
        for (const record of (await store?.list()) || []) records.set(record.id, record);
        const includeContent = new URL(req.url, 'http://localhost').searchParams.get('include') === 'content';
        return json(res, 200, { suttas: [...records.values()].map(record => {
          if (includeContent) return { type: 'sutta', ...record };
          const { id, title, subtitle, format, revision, createdAt, updatedAt } = record;
          return { id, title, subtitle, type: record.type ?? 'sutta', format, revision, createdAt, updatedAt };
        }) });
      }

      const creating = req.method === 'POST' && id === undefined;
      if (!creating && (req.method !== 'PATCH' || !id)) {
        res.setHeader('Allow', allowed);
        throw new ApiError(405, 'Method not allowed.');
      }
      if ((!key && !ownerAuthorized) || !store) throw new ApiError(503, 'Writes are not configured.');
      if (!ownerAuthorized && !hasBearerKey(req.headers.authorization, key)) {
        res.setHeader('WWW-Authenticate', 'Bearer');
        throw new ApiError(401, 'A valid Bearer API key is required.');
      }

      const changes = validate(await readJson(req), creating);
      const recordId = creating ? changes.id : id;
      const stored = await store.get(recordId);
      const current = stored || samples.get(recordId);
      const now = new Date().toISOString();
      if (creating) {
        if (current) throw new ApiError(409, 'This id already exists.');
      } else {
        if (!current) throw new ApiError(404, 'Sutta not found.');
        if (!req.headers['if-match']) throw new ApiError(428, 'Send the ETag from GET in If-Match.');
        if (req.headers['if-match'] !== etag(current)) throw new ApiError(412, 'Revision changed. Fetch the latest version.');
      }
      const record = {
        id: recordId, type: 'sutta', subtitle: '', summary: '', format: 'markdown',
        createdAt: now.slice(0, 10), ...current, ...changes,
        revision: (current?.revision || 0) + 1, updatedAt: now,
      };
      if (!await store.save(record, stored?.revision || 0)) {
        throw new ApiError(creating ? 409 : 412, 'Revision changed. Fetch the latest version.');
      }
      res.setHeader('ETag', etag(record));
      if (creating) res.setHeader('Location', `/api/suttas/${recordId}`);
      return json(res, creating ? 201 : 200, record);
    } catch (error) {
      if (error instanceof ApiError) return json(res, error.status, { error: error.message });
      console.error('Sutta API request failed', error.message);
      return json(res, 503, { error: 'Sutta storage is unavailable.' });
    }
  };
}

export function createHostedSuttaApi(env) {
  const { SUTTA_API_KEY: key, UPSTASH_REDIS_REST_URL: url, UPSTASH_REDIS_REST_TOKEN: token } = env;
  return createSuttaApi({ key, store: url && token ? createRedisStore(url, token) : null });
}
