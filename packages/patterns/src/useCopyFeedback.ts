import { useTranslation } from 'react-i18next'
import { useEffect, useRef, useState } from 'react'

const messageHistory = { current: '' }
type Feedback = { state: 'copied' | 'failed' | 'announced'; message: string }

export function formatStatusAnnouncement(message: string, previous: string) {
  return message === previous ? message + '\u00A0' : message
}

export function useCopyFeedback(
  kind: 'text' | 'link' = 'text',
  { duration = 2000, keepFailure = false } = {},
) {
  const { t } = useTranslation('shell')
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [statusText, setStatusText] = useState('')
  // VoiceOver deduplicates consecutive copies even across separate replies and code blocks.
  const directoryHistory = useRef('')
  const history = kind === 'link' ? directoryHistory : messageHistory

  useEffect(() => {
    if (!feedback) return
    const text = formatStatusAnnouncement(feedback.message, history.current)
    history.current = text
    setStatusText('')
    const frame = requestAnimationFrame(() => setStatusText(text))
    if (keepFailure && feedback.state === 'failed') return () => cancelAnimationFrame(frame)
    const timer = setTimeout(() => {
      setFeedback(null)
      setStatusText('')
    }, duration)
    return () => {
      clearTimeout(timer)
      cancelAnimationFrame(frame)
    }
  }, [feedback, history, duration, keepFailure])

  async function copy(text: string) {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setFeedback({
        state: 'copied',
        message: kind === 'link' ? t('Link copied') : t('Copied', { ns: 'common' }),
      })
    } catch {
      setFeedback({
        state: 'failed',
        message: kind === 'link' ? t('Could not copy link') : t('Copy failed', { ns: 'common' }),
      })
    }
  }

  function announce(message: string) {
    setFeedback({ state: 'announced', message })
  }

  return { state: feedback?.state, statusText, copy, announce }
}
