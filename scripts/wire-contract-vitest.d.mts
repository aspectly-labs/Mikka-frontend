import type { ViteUserConfig } from 'vitest/config'

export declare function resolveBackendContract(repoRoot: string): {
  backendDir: string
  hasBackend: boolean
  requireBackend: boolean
}

export declare function createVitestConfig(repoRoot: string, include: string[]): ViteUserConfig
