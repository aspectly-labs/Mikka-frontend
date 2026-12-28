import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import privateCatalogFs from '../../scripts/shadcnio/vite-fs.json' with { type: 'json' }

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { fs: privateCatalogFs },
  publicDir: '../../packages/ui/notices',
  build: { license: { fileName: 'licenses.md' } },
})
