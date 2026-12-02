import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const proxy = { '/api/': { target: 'http://127.0.0.1:4317', changeOrigin: true } }
const contentPolicy = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; media-src 'self' blob:; worker-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'"
const devPolicy = contentPolicy.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'").replace("connect-src 'self'", "connect-src 'self' ws://127.0.0.1:5173 ws://127.0.0.1:4173")
const headers = { 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' }

export default defineConfig({
  server: {
    host: '127.0.0.1', port: 5173, strictPort: true, cors: false, proxy, headers: { ...headers, 'Content-Security-Policy': devPolicy },
    fs: { strict: true, allow: ['src', 'public', 'node_modules', 'index.html'],
      deny: ['.env', '.env.*', '*.{crt,pem,key}', '**/.git/**', '**/backend/**', '**/scripts/**'] },
    watch: { ignored: ['**/backend/private/**', '**/backend/runtime/**'] },
  },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true, cors: false, proxy, headers },
  plugins: [react(), {
    name: 'private-development-routes',
    configureServer(server) {
      for (const path of ['/__open-in-editor', '/backend', '/scripts', '/.git']) {
        server.middlewares.use(path, (_req, res) => {
          res.writeHead(403, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' })
          res.end('Private project resource.')
        })
      }
    },
  }, {
    name: 'local-content-policy', apply: 'build',
    transformIndexHtml() {
      return [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: contentPolicy }, injectTo: 'head-prepend' }]
    },
  }],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/three/src/')) return 'three-core'
          if (id.includes('/node_modules/three/build/three.core')) return 'three-core'
          if (id.includes('/node_modules/three/')) return 'three-renderer'
        },
      },
    },
  },
})
