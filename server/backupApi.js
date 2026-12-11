import { ApiError, hasBearerKey, json, readJson } from './suttaApi.js';
import { createRedisCommand } from './suttaStore.js';
import { isSuttaBackup } from '../src/data/backupFormat.js';

export const BACKUP_KEY = 'sutta:private-backup:v1';
const MAX_BACKUP_BYTES = 4 * 1024 ** 2;

export function createBackupApi(env) {
  const {
    SUTTA_BACKUP_KEY: key, UPSTASH_REDIS_REST_URL: url, UPSTASH_REDIS_REST_TOKEN: token,
  } = env;
  const command = url && token ? createRedisCommand(url, token) : null;

  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    try {
      if (req.method !== 'GET' && req.method !== 'PUT') {
        res.setHeader('Allow', 'GET, PUT');
        throw new ApiError(405, 'Phương thức không được hỗ trợ.');
      }
      if (!key || !command) throw new ApiError(503, 'Máy chủ chưa cấu hình sao lưu Upstash.');
      if (!hasBearerKey(req.headers.authorization, key)) {
        res.setHeader('WWW-Authenticate', 'Bearer');
        throw new ApiError(401, 'Khóa sao lưu không hợp lệ.');
      }

      if (req.method === 'PUT') {
        const backup = await readJson(req, MAX_BACKUP_BYTES);
        if (!isSuttaBackup(backup)) throw new ApiError(400, 'Bản sao lưu không đúng định dạng.');
        if (await command('SET', BACKUP_KEY, JSON.stringify(backup)) !== 'OK') {
          throw new Error('Redis did not confirm the backup write.');
        }
        res.statusCode = 204;
        return res.end();
      }

      const stored = await command('GET', BACKUP_KEY);
      if (stored === null) throw new ApiError(404, 'Chưa có bản sao lưu trên Upstash.');
      const backup = JSON.parse(stored);
      if (!isSuttaBackup(backup)) throw new Error('Stored backup is invalid.');
      return json(res, 200, backup);
    } catch (error) {
      if (error instanceof ApiError) return json(res, error.status, { error: error.message });
      return json(res, 503, { error: 'Không thể truy cập kho sao lưu Upstash.' });
    }
  };
}
