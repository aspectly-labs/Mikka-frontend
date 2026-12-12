import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'

const target = process.env.MIKKA_API_ORIGIN
const preview = process.env.MIKKA_PREVIEW_ORIGIN
export default defineConfig({
  plugins: [react(), tailwind()],
  build: {
    license: { fileName: 'licenses.md' },
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react-runtime', test: /node_modules\/(react|react-dom|scheduler)\// },
            { name: 'tanstack', test: /node_modules\/@tanstack\// },
          ],
        },
      },
    },
  },
  server: {
    port: 5180,
    strictPort: true,
    allowedHosts: preview ? [new URL(preview).hostname] : [],
    proxy: target
      ? {
          '/mikka/api/': {
            target,
            changeOrigin: true,
            configure(proxy) {
              proxy.on('proxyReq', (out, req) => {
                // Preserve the backend's same-origin check through the local Vite proxy.
                const origin = req.headers.origin
                if (
                  origin &&
                  (origin === 'http://' + req.headers.host || origin === preview) &&
                  req.headers['sec-fetch-site'] === 'same-origin'
                ) {
                  out.setHeader('origin', new URL(target).origin)
                }
              })
            },
          },
        }
      : undefined,
  },
})
