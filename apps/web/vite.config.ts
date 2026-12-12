import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'

export default defineConfig(({ mode }) => {
  const { MIKKA_API_ORIGIN: target, MIKKA_PREVIEW_ORIGIN: preview } = loadEnv(
    mode,
    import.meta.dirname,
    'MIKKA_',
  )
  if (mode === 'workspace' && !target) {
    throw new Error(
      'Set MIKKA_API_ORIGIN to the isolated backend origin in apps/web/.env.workspace.local or the shell. See CONTRIBUTING.md.',
    )
  }
  return {
    plugins: [react(), tailwind()],
    publicDir: '../../packages/ui/notices',
    build: {
      license: { fileName: 'licenses.md' },
      // Browsers without native preload hints can still load chunks via module imports.
      modulePreload: { polyfill: false },
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              // Keep the UI bindings with React and allow the sheet implementation to load on demand.
              { name: 'ui-runtime', test: /node_modules\/(react|react-dom|scheduler|@ui-sdk\/react)\// },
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
  }
})
