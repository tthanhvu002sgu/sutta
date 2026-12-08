import process from 'node:process';
import { createHostedSuttaApi } from '../../server/suttaApi.js';

export default createHostedSuttaApi(process.env);
