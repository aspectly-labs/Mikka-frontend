import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'

const target = process.env.MIKKA_API_ORIGIN
const preview = process.env.MIKKA_PREVIEW_ORIGIN
export default defineConfig({
  plugins: [react(), tailwind()],
  publicDir: '../../packages/ui/notices',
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
          '/mikka/api/': { target, changeOrigin: false, ws: false },
          '^/mikka/v1/(?:live|devices)/[^/]+/socket(?:\\?|$)': { target, changeOrigin: false, ws: true },
        }
      : undefined,
  },
})
