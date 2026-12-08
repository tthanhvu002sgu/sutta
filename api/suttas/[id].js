import process from 'node:process';
import { createHostedSuttaApi } from '../../server/suttaApi.js';

const handle = createHostedSuttaApi(process.env);

export default function suttaById(req, res) {
  return handle(req, res, req.query?.id ?? new URL(req.url, 'http://localhost').pathname.split('/').pop());
}
