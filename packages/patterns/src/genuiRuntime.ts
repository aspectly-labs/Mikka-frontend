import { loadGenUi } from '@mikka/client'

export type GenUiRuntime = Awaited<ReturnType<typeof loadGenUi>>

let runtime: GenUiRuntime | null = null

export function bindGenUiRuntime(mod: GenUiRuntime) {
  runtime = mod
}

export function getGenUiRuntime(): GenUiRuntime {
  if (!runtime) throw new Error('GenUI runtime not initialized')
  return runtime
}

export async function ensureGenUiRuntime(): Promise<GenUiRuntime> {
  if (!runtime) runtime = await loadGenUi()
  return runtime
}
