import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';

export const MAX_LIBRARY_BYTES = 24 * 1024 ** 2;
const INLINE_BYTES = 6 * 1024 ** 2;
const CHUNK_CHARS = 1024 ** 2;
const CHUNK_TTL = 3600;
const WRITE_LIBRARY = `
local raw = redis.call('GET', KEYS[1])
local current = raw and cjson.decode(raw) or {}
if (current.revision or 0) ~= tonumber(ARGV[1]) then return 0 end
for i = 2, #KEYS do
  if redis.call('EXISTS', KEYS[i]) == 0 then return -1 end
end
for i = 2, #KEYS do redis.call('PERSIST', KEYS[i]) end
redis.call('SET', KEYS[1], ARGV[2])
for _, chunk in ipairs(current.chunks or {}) do redis.call('EXPIRE', chunk, tonumber(ARGV[3])) end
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
  return {
    async read(key) {
      const stored = JSON.parse(await command('GET', key));
      if (!stored?.chunks) return stored;
      const parts = await mapChunks(stored.chunks, chunk => command('GET', chunk));
      if (parts.some(part => typeof part !== 'string')) throw new Error('Missing library chunk');
      return {
        revision: stored.revision, legacyImported: stored.legacyImported,
        library: JSON.parse(parts.join('')),
      };
    },

    async save(key, record, revision) {
      const value = JSON.stringify(record);
      if (Buffer.byteLength(value) <= INLINE_BYTES &&
          Buffer.byteLength(JSON.stringify(value)) <= INLINE_BYTES) {
        return await command('EVAL', WRITE_LIBRARY, 1, key, revision, value, CHUNK_TTL) === 1;
      }

      // Stage a uniquely named copy before atomically publishing the new revision.
      const prefix = `${key}:version:${randomUUID()}:`;
      const library = JSON.stringify(record.library);
      const chunks = [];
      let offset = 0;
      while (offset < library.length) {
        let end = Math.min(offset + CHUNK_CHARS, library.length);
        const last = library.charCodeAt(end - 1);
        if (end < library.length && last >= 0xd800 && last <= 0xdbff) end -= 1;
        chunks.push({ key: prefix + chunks.length, offset, end });
        offset = end;
      }
      const staged = await mapChunks(chunks, part =>
        command('SET', part.key, library.slice(part.offset, part.end), 'EX', CHUNK_TTL)
      );
      if (!staged.every(result => result === 'OK')) throw new Error('Library staging failed');

      const keys = chunks.map(part => part.key);
      const manifest = JSON.stringify({ revision: record.revision, legacyImported: record.legacyImported, chunks: keys });
      const saved = await command('EVAL', WRITE_LIBRARY, 1 + keys.length, key, ...keys, revision, manifest, CHUNK_TTL);
      if (saved === -1) throw new Error('Library staging expired');
      return saved === 1;
    },
  };
}
