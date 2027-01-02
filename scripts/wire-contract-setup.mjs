import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveBackendContract } from './wire-contract-vitest.mjs'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const { backendDir, hasBackend, requireBackend } = resolveBackendContract(repoRoot)

let cachedContracts

function loadContracts() {
  if (!hasBackend) return Promise.resolve(null)
  if (!cachedContracts) {
    const prefix = '@mikka-backend/lib/desktop-rpc/'
    cachedContracts = Promise.all([import(prefix + 'schemas.ts'), import(prefix + 'output-schemas.ts')]).then(
      ([inputMod, outputMod]) => ({
        desktopActionSchemas: inputMod.desktopActionSchemas,
        desktopActionOutputSchemas: outputMod.desktopActionOutputSchemas,
      }),
    )
  }
  return cachedContracts
}

globalThis.__mikkaWireContract = {
  hasBackend,
  requireBackend,
  backendDir,
  load: loadContracts,
}
