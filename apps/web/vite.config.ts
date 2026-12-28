import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { defineConfig, loadEnv, normalizePath, type PreviewServer, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import privateCatalogFs from '../../scripts/shadcnio/vite-fs.json' with { type: 'json' }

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
    MIKKA_PUBLIC_TURNSTILE_SITE_KEY: siteKey = '',
    MIKKA_API_ORIGIN: target,
    MIKKA_PREVIEW_ORIGIN: preview,
    MIKKA_WEB_BASE: base = '/',
  } = loadEnv(mode, import.meta.dirname, 'MIKKA_')
  if (mode === 'workspace' && !target) {
    throw new Error(
      'Set MIKKA_API_ORIGIN to the isolated backend origin in apps/web/.env.workspace.local or the shell. See CONTRIBUTING.md.',
    )
  }
  const clientManifest = resolve(import.meta.dirname, '../../packages/client/package.json')
  const client = createRequire(clientManifest)
  const eveRoot = normalizePath(dirname(client.resolve('eve/package.json'))) + '/'
  return {
    base,
    define: { __MIKKA_TURNSTILE_SITE_KEY__: JSON.stringify(siteKey) },
    plugins: [
      {
        name: 'eve-shared-zod',
        enforce: 'pre',
        resolveId(id, importer) {
          // Eve ships its own compiled Zod. Share the client's full ESM entry only at the same version.
          if (id !== '#compiled/zod/index.js' || !importer?.startsWith(eveRoot)) return
          if (client('eve/package.json').devDependencies?.zod === client('zod/package.json').version)
            return this.resolve('zod', clientManifest)
        },
      },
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
      fs: privateCatalogFs,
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
