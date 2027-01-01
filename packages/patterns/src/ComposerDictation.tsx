import { lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@mikka/ui'
import { LoaderCircle, Mic } from 'lucide-react'

const LazyDictationSession = lazy(() => import('./ComposerDictationRuntime'))

export function isDictationSupported(): boolean {
  return (
    typeof MediaRecorder !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function'
  )
}

export function appendTranscript(current: string, transcript: string): string {
  const clean = transcript.trim()
  if (!clean) return current
  if (!current.trim()) return clean
  return /\s$/.test(current) ? `${current}${clean}` : `${current} ${clean}`
}

export function ComposerDictationButton({
  active,
  setActive,
  disabled,
  onTranscript,
  onError,
}: {
  active: boolean
  setActive: (active: boolean) => void
  disabled?: boolean
  onTranscript: (text: string) => void
  onError: (message: string | undefined) => void
}) {
  const { t } = useTranslation('threads')
  if (!isDictationSupported()) return null
  if (!active) {
    return (
      <span data-slot="composer-dictation" data-phase="idle" className="inline-flex items-center">
        <Button
          variant="icon"
          aria-label={t('Dictate')}
          aria-pressed={false}
          title={t('Dictate')}
          disabled={disabled}
          onClick={() => setActive(true)}
        >
          <Mic aria-hidden="true" />
        </Button>
      </span>
    )
  }
  return (
    <Suspense
      fallback={
        <span data-slot="composer-dictation" data-phase="idle" className="inline-flex items-center">
          <Button variant="icon" aria-label={t('Dictate')} disabled>
            <LoaderCircle aria-hidden="true" />
          </Button>
        </span>
      }
    >
      <LazyDictationSession
        disabled={disabled}
        onIdle={() => setActive(false)}
        onTranscript={onTranscript}
        onError={onError}
      />
    </Suspense>
  )
}
