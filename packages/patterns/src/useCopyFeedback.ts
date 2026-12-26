import { useEffect, useRef, useState } from 'react'

const messageHistory = { current: '' }
const labels = {
  text: { copied: '已复制', failed: '复制失败' },
  link: { copied: '已复制链接', failed: '复制链接失败' },
}

type Feedback = { state: 'copied' | 'failed' | 'announced'; message: string }

export function formatStatusAnnouncement(message: string, previous: string) {
  return message === previous ? message + '\u00A0' : message
}

export function useCopyFeedback(
  kind: keyof typeof labels = 'text',
  { duration = 2000, keepFailure = false } = {},
) {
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
      setFeedback({ state: 'copied', message: labels[kind].copied })
    } catch {
      setFeedback({ state: 'failed', message: labels[kind].failed })
    }
  }

  function announce(message: string) {
    setFeedback({ state: 'announced', message })
  }

  return { state: feedback?.state, statusText, copy, announce }
}
