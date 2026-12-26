import { defineConfig, loadEnv, type PreviewServer, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'

// The isolated account runner opens the public mount without a slash and
// deliberately refuses redirects when presenting a session.
function serveMount({ config, middlewares }: ViteDevServer | PreviewServer) {
  const mount = config.base.slice(0, -1)
  if (!mount) return
  middlewares.use((req, _res, next) => {
    if (req.url === mount || req.url?.startsWith(mount + '?')) {
      req.url = config.base + req.url.slice(mount.length)
    }
    next()
  })
}

export default defineConfig(({ mode }) => {
  const {
    MIKKA_API_ORIGIN: target,
    MIKKA_PREVIEW_ORIGIN: preview,
    MIKKA_WEB_BASE: base = '/',
  } = loadEnv(mode, import.meta.dirname, 'MIKKA_')
  if (mode === 'workspace' && !target) {
    throw new Error(
      'Set MIKKA_API_ORIGIN to the isolated backend origin in apps/web/.env.workspace.local or the shell. See CONTRIBUTING.md.',
    )
  }
  return {
    base,
    plugins: [
      react(),
      tailwind(),
      { name: 'mikka-mount', configureServer: serveMount, configurePreviewServer: serveMount },
    ],
    publicDir: '../../packages/ui/notices',
    build: {
      license: { fileName: 'licenses.md' },
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              // Keep the UI bindings with React and allow the sheet implementation to load on demand.
              {
                name: 'ui-runtime',
                test: /node_modules\/(react|react-dom|scheduler|@ui-sdk\/react)\//,
                priority: 20,
              },
              // Keep shared patterns/client/TanStack runtime together while leaving lazy Settings schemas outside eager boot.
              {
                name: 'app-shared',
                test: /(?:node_modules\/(?:@tanstack|lucide-react|zod)\/|packages\/client\/src\/(?!settings\.ts$)|packages\/patterns\/src\/controls\.tsx$)/,
                priority: 10,
              },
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
