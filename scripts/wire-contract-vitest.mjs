import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export function resolveBackendContract(repoRoot) {
  const configured = process.env.MIKKA_BACKEND_DIR?.trim()
  const backendDir = resolve(repoRoot, configured || '../Mikka')
  const hasBackend =
    existsSync(resolve(backendDir, 'lib/desktop-rpc/schemas.ts')) &&
    existsSync(resolve(backendDir, 'lib/desktop-rpc/output-schemas.ts'))
  return {
    backendDir,
    hasBackend,
    requireBackend: process.env.MIKKA_REQUIRE_BACKEND_CONTRACT === '1',
  }
}

export function createVitestConfig(repoRoot, include) {
  const { backendDir, hasBackend } = resolveBackendContract(repoRoot)
  const protocolDir = resolve(backendDir, 'packages/protocol')
  const protocolPkgPath = resolve(protocolDir, 'package.json')
  const protocolExports =
    hasBackend && existsSync(protocolPkgPath) ? JSON.parse(readFileSync(protocolPkgPath, 'utf8')).exports : {}

  return {
    plugins: hasBackend
      ? [
          {
            name: 'mikka-backend-contracts',
            resolveId(id) {
              if (id === 'server-only') return '\0server-only'
              if (id === '@mikka/protocol' || id.startsWith('@mikka/protocol/')) {
                const key = id === '@mikka/protocol' ? '.' : './' + id.slice('@mikka/protocol/'.length)
                const target = protocolExports[key]
                if (typeof target === 'string') return resolve(protocolDir, target)
              }
            },
            load(id) {
              if (id === '\0server-only') return ''
            },
          },
        ]
      : [],
    resolve: hasBackend
      ? {
          alias: [
            { find: /^@mikka-backend\/(.*)$/, replacement: resolve(backendDir, '$1') },
            { find: /^@\/(.*)$/, replacement: resolve(backendDir, '$1') },
          ],
        }
      : undefined,
    server: hasBackend ? { fs: { allow: [repoRoot, backendDir] } } : undefined,
    test: {
      allowOnly: false,
      include,
      setupFiles: [resolve(repoRoot, 'scripts/wire-contract-setup.mjs')],
    },
  }
}
