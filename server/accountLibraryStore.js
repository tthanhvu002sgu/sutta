import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { emptyLibrary } from '../src/data/personalLibrary.js';

export const MAX_LIBRARY_BYTES = 24 * 1024 ** 2;
const INLINE_BYTES = 6 * 1024 ** 2;
const CHUNK_CHARS = 1024 ** 2;
const CHUNK_TTL = 3600;
const positionKey = key => `{${key}}:positions`;
const CHECK_REVISION = `
local raw = redis.call('GET', KEYS[2]) or redis.call('GET', KEYS[1])
local current = raw and cjson.decode(raw) or {}
if (current.revision or 0) ~= tonumber(ARGV[1]) then return 0 end
`;
const WRITE_LIBRARY = CHECK_REVISION + `
local last_new = 2 + tonumber(ARGV[4])
for i = 3, last_new do
  if redis.call('EXISTS', KEYS[i]) == 0 then return -1 end
end
for i = 3, last_new do redis.call('PERSIST', KEYS[i]) end
redis.call('SET', KEYS[1], ARGV[2])
redis.call('DEL', KEYS[2])
for i = last_new + 1, #KEYS do redis.call('EXPIRE', KEYS[i], tonumber(ARGV[3])) end
return 1
`;
const WRITE_POSITIONS = CHECK_REVISION + `
redis.call('SET', KEYS[2], ARGV[2])
return 1
`;

async function mapChunks(chunks, fn) {
  const result = [];
  for (let start = 0; start < chunks.length; start += 4) {
    result.push(...await Promise.all(chunks.slice(start, start + 4).map(fn)));
  }
  return result;
}

export function createAccountLibraryStore(command) {
  async function commit(key, value, newKeys, previous) {
    const keys = [key, positionKey(key), ...newKeys, ...(previous.chunks || []), ...(previous.batchKeys || [])];
    const saved = await command('EVAL', WRITE_LIBRARY, keys.length, ...keys,
      previous.revision, value, CHUNK_TTL, newKeys.length);
    if (saved === -1) throw new Error('Library staging expired');
    return saved === 1;
  }

  async function stage(key, serialized) {
    const chunks = [];
    let offset = 0;
    while (offset < serialized.length) {
      let end = Math.min(offset + CHUNK_CHARS, serialized.length);
      const last = serialized.charCodeAt(end - 1);
      if (end < serialized.length && last >= 0xd800 && last <= 0xdbff) end -= 1;
      chunks.push({ key: key + ':' + chunks.length, offset, end });
      offset = end;
    }
    const staged = await mapChunks(chunks, part =>
      command('SET', part.key, serialized.slice(part.offset, part.end), 'EX', CHUNK_TTL)
    );
    if (!staged.every(result => result === 'OK')) throw new Error('Library staging failed');
    return chunks.map(part => part.key);
  }

  async function readChunks(stored) {
    const parts = await mapChunks(stored.chunks, chunk => command('GET', chunk));
    if (parts.some(part => typeof part !== 'string')) throw new Error('Missing library chunk');
    const library = JSON.parse(parts.join(''));
    if (stored.positions) library.positions = stored.positions;
    return { ...stored, library };
  }

  const store = {
    async read(key, includeLibrary = true) {
      // Read both keys together so the content and position revisions come from the same snapshot.
      const [raw, progress] = await command('MGET', key, positionKey(key));
      let stored = JSON.parse(raw);
      if (progress) {
        const overlay = JSON.parse(progress);
        stored = { ...(stored || { library: emptyLibrary }), ...overlay };
        if (stored.library) stored.library = { ...stored.library, positions: overlay.positions };
      }
      return includeLibrary ? store.readContents(stored) : stored;
    },

    async readContents(stored) {
      if (stored?.batches) {
        const batches = await mapChunks(stored.batches, batch => store.readBatch(batch));
        return { ...stored, library: { ...stored.library, documents: batches.flatMap(batch => batch.library.documents) } };
      }
      return stored?.chunks ? readChunks(stored) : stored;
    },

    async readForPositions(key) {
      const progress = await command('GET', positionKey(key));
      return progress ? JSON.parse(progress) : store.read(key, false);
    },

    async save(key, record, previous) {
      const { library, ...metadata } = record;
      const serialized = JSON.stringify(library);
      if (Buffer.byteLength(serialized) <= INLINE_BYTES) {
        const value = `${JSON.stringify(metadata).slice(0, -1)},"library":${serialized}}`;
        if (Buffer.byteLength(JSON.stringify(value)) <= INLINE_BYTES) return commit(key, value, [], previous);
      }

      // Stage a uniquely named copy before atomically publishing the new revision.
      const keys = await stage(`${key}:version:${randomUUID()}`, serialized);
      return commit(key, JSON.stringify({ ...metadata, chunks: keys }), keys, previous);
    },

    async savePositions(key, revision, changes, previous) {
      let positions = previous.positions ?? previous.library?.positions;
      // Older chunked snapshots stored positions inside the chunks.
      if (previous.chunks && !positions) {
        const stored = await readChunks(previous);
        positions = stored.library.positions;
      }
      const updated = { ...positions, ...changes };
      for (const [id, value] of Object.entries(changes)) {
        if (value === null) delete updated[id];
      }
      const value = JSON.stringify({ revision, legacyImported: previous.legacyImported, positions: updated });
      return await command('EVAL', WRITE_POSITIONS, 2, key, positionKey(key), previous.revision, value) === 1;
    },

    async stageBatch(key, documents) {
      const chunks = await stage(`${key}:${randomUUID()}`, JSON.stringify({ documents }));
      const metadata = JSON.stringify({ chunks, ids: documents.map(doc => doc.id) });
      if (await command('SET', key, metadata, 'NX', 'EX', CHUNK_TTL) !== 'OK' &&
          !await command('GET', key)) throw new Error('Batch staging failed');
    },

    async readBatches(keys) {
      return (await command('MGET', ...keys)).map(stored => JSON.parse(stored));
    },

    async readBatch(key) {
      const stored = JSON.parse(await command('GET', key));
      return stored && readChunks(stored);
    },

    async publish(key, record, batches, parts, previous) {
      const batchKeys = batches.flatMap((batch, index) => [batch, ...parts[index].chunks]);
      return commit(key, JSON.stringify({ ...record, batches, batchKeys }), batchKeys, previous);
    },
  };
  return store;
}
