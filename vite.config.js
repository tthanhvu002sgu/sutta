import { resolve } from 'node:path'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { createSuttaApi } from './server/suttaApi.js'
import { createLocalStore } from './server/suttaStore.js'

export default defineConfig(({ mode }) => ({
  plugins: [react(), {
    name: 'sutta-local-api',
    configureServer(server) {
      const { SUTTA_API_KEY: key } = loadEnv(mode, server.config.root, 'SUTTA_')
      const path = resolve(server.config.root, 'sutta-store.local')
      const handle = createSuttaApi({ key, store: createLocalStore(path) })
      server.watcher.unwatch([path, `${path}.tmp`])
      server.middlewares.use('/api/suttas', (req, res) => {
        const { pathname } = new URL(req.url, 'http://localhost')
        const id = pathname.replace(/^\//, '') || undefined
        return handle(req, res, id)
      })
    },
  }],
  base: './',
}))
