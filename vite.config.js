import { resolve } from 'node:path'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { createSuttaApi } from './server/suttaApi.js'
import { createLocalStore } from './server/suttaStore.js'
import { createBackupApi } from './server/backupApi.js'
import { createAccountApi } from './server/accountApi.js'

export default defineConfig(({ mode }) => ({
  plugins: [react(), {
    name: 'sutta-local-api',
    configureServer(server) {
      const env = loadEnv(mode, server.config.root, ['SUTTA_', 'UPSTASH_', 'GOOGLE_'])
      const { SUTTA_API_KEY: key } = env
      const path = resolve(server.config.root, 'sutta-store.local')
      const handle = createSuttaApi({ key, store: createLocalStore(path) })
      server.watcher.unwatch([path, `${path}.tmp`])
      server.middlewares.use('/api/backup', createBackupApi(env))
      const accountApi = createAccountApi(env)
      server.middlewares.use((req, res, next) => {
        const { pathname } = new URL(req.url, 'http://localhost')
        if (pathname.startsWith('/api/auth/') || pathname === '/api/me/library') return accountApi(req, res)
        next()
      })
      server.middlewares.use('/api/suttas', (req, res) => {
        const { pathname } = new URL(req.url, 'http://localhost')
        const id = pathname.replace(/^\//, '') || undefined
        return handle(req, res, id)
      })
    },
  }],
  base: './',
}))
