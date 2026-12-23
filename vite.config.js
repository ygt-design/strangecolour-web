import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

/** Serve api/arena.js from the dev server, so local dev runs the same proxy as Vercel. */
function arenaProxyDev() {
  return {
    name: 'arena-proxy-dev',
    apply: 'serve',
    configureServer(server) {
      const env = loadEnv(server.config.mode, server.config.root, '')
      process.env.ARENA_API_KEY ??= env.ARENA_API_KEY
      process.env.VITE_GROUP_SLUG ??= env.VITE_GROUP_SLUG

      server.middlewares.use('/api/arena', async (req, res, next) => {
        try {
          const { GET } = await server.ssrLoadModule('/api/arena.js')
          const response = await GET(new Request(new URL(req.url, 'http://localhost')))
          res.statusCode = response.status
          response.headers.forEach((value, key) => res.setHeader(key, value))
          res.end(await response.text())
        } catch (err) {
          next(err)
        }
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), arenaProxyDev()],
})
