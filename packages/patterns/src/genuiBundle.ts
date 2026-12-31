import { loadGenUi } from '@mikka/client'
import { bindGenUiRuntime } from './genuiRuntime'
import { RichHtmlPreview } from './RichHtmlPreview'
import { StructuredCardEntry } from './StructuredCardRegistry'

let ready: Promise<void> | null = null

export function initGenUiBundle(): Promise<void> {
  if (!ready) {
    ready = loadGenUi()
      .then(bindGenUiRuntime)
      .catch((error: unknown) => {
        ready = null
        throw error
      })
  }
  return ready
}

export { RichHtmlPreview, StructuredCardEntry }
