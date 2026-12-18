import { resolve } from 'node:path'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { createSuttaApi } from './server/suttaApi.js'
import { createLocalStore } from './server/suttaStore.js'
import { createBackupApi } from './server/backupApi.js'
import { createAccountApi } from './server/accountApi.js'

const mermaidParserRuntime = '\0sutta:mermaid-parser-runtime'
const mermaidRuntimeExports = [
  '__name',
  'AbstractAstReflection',
  'loadGrammarFromJson',
  'DefaultValueConverter',
  'DefaultTokenBuilder',
  'createDefaultCoreModule',
  'createDefaultSharedCoreModule',
  'inject',
  'EmptyFileSystem',
  'lib_exports',
].join(', ')

function splitMermaidParser() {
  let runtime
  return {
    name: 'sutta-split-mermaid-parser',
    apply: 'build',
    resolveId(id) {
      if (id === mermaidParserRuntime) return id
    },
    load(id) {
      if (id === mermaidParserRuntime) return runtime
    },
    transform(source, id) {
      if (!id.includes('/@mermaid-js/parser/dist/chunks/mermaid-parser.core/')) return
      // The published module bundles Langium and the generated Mermaid syntax in a single file.
      const syntaxStart = source.indexOf('\n// src/language/generated/ast.ts')
      if (syntaxStart === -1) return
      runtime = source.slice(0, syntaxStart) + `\nexport { ${mermaidRuntimeExports} };\n`
      return {
        code: `import { ${mermaidRuntimeExports} } from ${JSON.stringify(mermaidParserRuntime)};\n${source.slice(syntaxStart)}`,
        map: null,
      }
    },
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), splitMermaidParser(), {
    name: 'sutta-local-api',
    configureServer(server) {
      const env = loadEnv(mode, server.config.root, ['SUTTA_', 'UPSTASH_', 'GOOGLE_'])
      const { SUTTA_API_KEY: key } = env
      const path = resolve(server.config.root, 'sutta-store.local')
      const publicStore = createLocalStore(path)
      const handle = createSuttaApi({ key, store: publicStore })
      server.watcher.unwatch([path, `${path}.tmp`])
      server.middlewares.use('/api/backup', createBackupApi(env))
      const accountApi = createAccountApi(env, { publicStore })
      server.middlewares.use((req, res, next) => {
        const { pathname } = new URL(req.url, 'http://localhost')
        if (pathname.startsWith('/api/auth/') || pathname.startsWith('/api/me/')) return accountApi(req, res)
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
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: 'mermaid-parser-runtime', test: id => id === mermaidParserRuntime }],
        },
      },
    },
  },
}))
