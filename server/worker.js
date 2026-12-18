import { createServer } from 'node:http';
import { httpServerHandler } from 'cloudflare:node';
import { env } from 'cloudflare:workers';
import { createBackupApi } from './backupApi.js';
import { createHostedSuttaApi } from './suttaApi.js';
import { createAccountApi } from './accountApi.js';

const accountApi = createAccountApi(env);

const server = createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (pathname === '/api/backup') return createBackupApi(env)(req, res);
  if (pathname.startsWith('/api/auth/') || pathname.startsWith('/api/me/')) return accountApi(req, res);
  const suttaRoute = /^\/api\/suttas(?:\/([^/]+))?\/?$/.exec(pathname);
  if (suttaRoute) return createHostedSuttaApi(env)(req, res, suttaRoute[1]);
  res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ error: 'API route not found.' }));
});

const api = httpServerHandler(server);

export default {
  fetch(request, bindings, ctx) {
    return new URL(request.url).pathname.startsWith('/api/')
      ? api.fetch(request, bindings, ctx)
      : bindings.ASSETS.fetch(request);
  },
};
