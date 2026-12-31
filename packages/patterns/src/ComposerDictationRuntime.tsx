import { useEffect, useRef, useState } from 'react'
import { useTranslation, type UseTranslationResponse } from 'react-i18next'
import { describeError, loadComposerApi, MAX_DICTATION_AUDIO_BYTES } from '@mikka/client'
import { Button } from '@mikka/ui'
import { LoaderCircle, Mic, Square } from 'lucide-react'

type Translate = UseTranslationResponse<'threads', undefined>['t']
type DictationPhase = 'idle' | 'requesting' | 'recording' | 'transcribing'

const PREFERRED_AUDIO_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
] as const

export function pickDictationMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined
  }
  return PREFERRED_AUDIO_TYPES.find((mime) => MediaRecorder.isTypeSupported(mime))
}

export function formatRecordingDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds))
  const minutes = Math.floor(safe / 60)
  const seconds = safe % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

function stopMediaStream(stream: MediaStream | null) {
  if (!stream) return
  for (const track of stream.getTracks()) track.stop()
}

async function runTranscription({
  blob,
  t,
  requestRef,
  mountedRef,
  onTranscript,
  onError,
  onIdle,
}: {
  blob: Blob
  t: Translate
  requestRef: React.RefObject<AbortController | null>
  mountedRef: React.RefObject<boolean>
  onTranscript: (text: string) => void
  onError: (message: string | undefined) => void
  onIdle: () => void
}) {
  if (blob.size <= 0) {
    onError(t('Recording is empty.'))
    if (mountedRef.current) onIdle()
    return
  }
  if (blob.size > MAX_DICTATION_AUDIO_BYTES) {
    onError(t('Recording exceeds the 10 MB limit.'))
    if (mountedRef.current) onIdle()
    return
  }
  const ctrl = new AbortController()
  requestRef.current = ctrl
  try {
    const { composerApi } = await loadComposerApi()
    const { text } = await composerApi.transcribeDictation(blob, crypto.randomUUID(), ctrl.signal)
    if (!mountedRef.current || ctrl.signal.aborted) return
    if (text.trim()) onTranscript(text)
  } catch (error) {
    if (!mountedRef.current || ctrl.signal.aborted) return
    onError(describeError(error))
  } finally {
    if (requestRef.current === ctrl) requestRef.current = null
    if (mountedRef.current) onIdle()
  }
}

async function openMicrophone(t: Translate): Promise<{ stream: MediaStream } | { error: string }> {
  try {
    return { stream: await navigator.mediaDevices.getUserMedia({ audio: true }) }
  } catch (error) {
    const name = error instanceof Error ? error.name : ''
    return {
      error:
        name === 'NotFoundError' || name === 'DevicesNotFoundError'
          ? t('No microphone found.')
          : t('Microphone access denied.'),
    }
  }
}

function detachAndStopRecorder(recorder: MediaRecorder | null) {
  if (!recorder) return
  recorder.ondataavailable = null
  recorder.onerror = null
  recorder.onstop = null
  if (recorder.state !== 'inactive') recorder.stop()
}

function attachRecorderHandlers({
  recorder,
  mimeType,
  chunksRef,
  cleanupRecording,
  mountedRef,
  t,
  requestRef,
  callbacksRef,
  setPhase,
}: {
  recorder: MediaRecorder
  mimeType: string | undefined
  chunksRef: React.RefObject<Blob[]>
  cleanupRecording: () => void
  mountedRef: React.RefObject<boolean>
  t: Translate
  requestRef: React.RefObject<AbortController | null>
  callbacksRef: React.RefObject<{
    onTranscript: (text: string) => void
    onError: (message: string | undefined) => void
  }>
  setPhase: (phase: DictationPhase) => void
}) {
  recorder.ondataavailable = (event: BlobEvent) => {
    if (event.data && event.data.size > 0) chunksRef.current.push(event.data)
  }
  recorder.onerror = () => {
    cleanupRecording()
    if (!mountedRef.current) return
    setPhase('idle')
    callbacksRef.current.onError(t('Connection failed. Try again.', { ns: 'common' }))
  }
  recorder.onstop = () => {
    cleanupRecording()
    const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mimeType || 'audio/webm' })
    chunksRef.current = []
    if (!mountedRef.current) return
    setPhase('transcribing')
    void runTranscription({
      blob,
      t,
      requestRef,
      mountedRef,
      onTranscript: (text) => callbacksRef.current.onTranscript(text),
      onError: (msg) => callbacksRef.current.onError(msg),
      onIdle: () => setPhase('idle'),
    })
  }
}

function useDictationRuntime({
  disabled,
  autoStart,
  onTranscript,
  onError,
}: {
  disabled?: boolean
  autoStart?: boolean
  onTranscript: (text: string) => void
  onError: (message: string | undefined) => void
}) {
  const { t } = useTranslation('threads')
  const [phase, setPhase] = useState<DictationPhase>('idle')
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const requestRef = useRef<AbortController | null>(null)
  const startingRef = useRef(false)
  const mountedRef = useRef(true)
  const startedOnce = useRef(false)
  const callbacksRef = useRef({ onTranscript, onError })
  callbacksRef.current = { onTranscript, onError }

  const cleanupRecording = () => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
    stopMediaStream(streamRef.current)
    streamRef.current = null
    recorderRef.current = null
  }

  async function start() {
    if (disabled || startingRef.current || phase !== 'idle') return
    startingRef.current = true
    setPhase('requesting')
    callbacksRef.current.onError(undefined)
    try {
      const mic = await openMicrophone(t)
      if ('error' in mic) {
        if (mountedRef.current) setPhase('idle')
        return callbacksRef.current.onError(mic.error)
      }
      const { stream } = mic
      if (!mountedRef.current) return stopMediaStream(stream)
      cleanupRecording()
      const mimeType = pickDictationMimeType()
      try {
        const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
        streamRef.current = stream
        recorderRef.current = recorder
        chunksRef.current = []
        attachRecorderHandlers({
          recorder,
          mimeType,
          chunksRef,
          cleanupRecording,
          mountedRef,
          t,
          requestRef,
          callbacksRef,
          setPhase,
        })
        recorder.start()
        setElapsedSeconds(0)
        setPhase('recording')
        timerRef.current = setInterval(() => setElapsedSeconds((prev) => prev + 1), 1000)
      } catch {
        // boundary-fallback: browser MediaRecorder constructor/start may throw even after isTypeSupported
        stopMediaStream(stream)
        cleanupRecording()
        setPhase('idle')
        callbacksRef.current.onError(t('Connection failed. Try again.', { ns: 'common' }))
      }
    } finally {
      startingRef.current = false
    }
  }

  useEffect(() => {
    mountedRef.current = true
    if (autoStart && !startedOnce.current) {
      startedOnce.current = true
      void start()
    }
    return () => {
      mountedRef.current = false
      requestRef.current?.abort()
      detachAndStopRecorder(recorderRef.current)
      cleanupRecording()
    }
  }, [])

  function stop() {
    const recorder = recorderRef.current
    if (recorder && recorder.state !== 'inactive') return recorder.stop()
    cleanupRecording()
    setPhase('idle')
  }

  return {
    phase,
    elapsedSeconds,
    toggle: () => (phase === 'recording' ? stop() : phase === 'idle' && void start()),
  }
}

export function ComposerDictationSession({
  disabled,
  autoStart,
  onTranscript,
  onError,
}: {
  disabled?: boolean
  autoStart?: boolean
  onTranscript: (text: string) => void
  onError: (message: string | undefined) => void
}) {
  const { t } = useTranslation('threads')
  const { phase, elapsedSeconds, toggle } = useDictationRuntime({
    disabled,
    autoStart,
    onTranscript,
    onError,
  })
  return (
    <span data-slot="composer-dictation" data-phase={phase} className="inline-flex items-center">
      {phase === 'recording' ? (
        <Button
          variant="destructive"
          aria-label={t('Stop dictation')}
          aria-pressed={true}
          title={t('Stop dictation')}
          onClick={toggle}
        >
          <span
            data-slot="dictation-dot"
            aria-hidden="true"
            className="size-2 shrink-0 rounded-full bg-destructive"
          />
          <Square aria-hidden="true" />
          <span>{formatRecordingDuration(elapsedSeconds)}</span>
        </Button>
      ) : phase === 'transcribing' ? (
        <Button variant="outline" aria-label={t('Transcribing…')} disabled>
          <span className="thinking-spinner inline-flex items-center">
            <LoaderCircle aria-hidden="true" />
          </span>
          <span>{t('Transcribing…')}</span>
        </Button>
      ) : phase === 'requesting' ? (
        <Button variant="icon" aria-label={t('Dictate')} disabled>
          <LoaderCircle aria-hidden="true" />
        </Button>
      ) : (
        <Button
          variant="icon"
          aria-label={t('Dictate')}
          aria-pressed={false}
          title={t('Dictate')}
          disabled={disabled}
          onClick={toggle}
        >
          <Mic aria-hidden="true" />
        </Button>
      )}
    </span>
  )
}

export default ComposerDictationSession
