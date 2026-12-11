import { readFile, rename, writeFile } from 'node:fs/promises';

export function createLocalStore(path) {
  let pending = Promise.resolve();

  async function read() {
    try {
      return new Map(JSON.parse(await readFile(path, 'utf8')));
    } catch (error) {
      if (error.code === 'ENOENT') return new Map();
      throw error;
    }
  }

  return {
    async list() {
      return [...(await read()).values()];
    },
    async get(id) {
      return (await read()).get(id) || null;
    },
    save(record, revision) {
      const write = pending.then(async () => {
        const records = await read();
        if ((records.get(record.id)?.revision || 0) !== revision) return false;
        records.set(record.id, record);
        await writeFile(`${path}.tmp`, JSON.stringify([...records]));
        await rename(`${path}.tmp`, path);
        return true;
      });
      pending = write.catch(() => {});
      return write;
    },
  };
}

const STORE_KEY = 'sutta:public-library:v1';
const SAVE_IF_CURRENT = `
local current = redis.call('HGET', KEYS[1], ARGV[1])
local revision = current and cjson.decode(current).revision or 0
if revision ~= tonumber(ARGV[2]) then return 0 end
redis.call('HSET', KEYS[1], ARGV[1], ARGV[3])
return 1
`;

export function createRedisCommand(url, token) {
  return async (...args) => {
    const response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error(`Redis HTTP ${response.status}`);
    const { result, error } = await response.json();
    if (error) throw new Error('Redis command failed');
    return result;
  };
}

export function createRedisStore(url, token) {
  const command = createRedisCommand(url, token);
  return {
    async list() {
      return (await command('HVALS', STORE_KEY)).map(value => JSON.parse(value));
    },
    async get(id) {
      return JSON.parse(await command('HGET', STORE_KEY, id));
    },
    async save(record, revision) {
      const result = await command('EVAL', SAVE_IF_CURRENT, 1, STORE_KEY,
        record.id, revision, JSON.stringify(record));
      return result === 1;
    },
  };
}
