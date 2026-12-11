import process from 'node:process';
import { createBackupApi } from '../server/backupApi.js';

export default createBackupApi(process.env);
