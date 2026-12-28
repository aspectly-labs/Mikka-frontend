import { useTranslation } from 'react-i18next'
import { useCallback, useRef, useState } from 'react'
import { Button } from '@mikka/ui'

type Props = { siteKey: string; onToken: (token: string | null) => void }
type Turnstile = {
  render(container: HTMLElement, options: Record<string, unknown>): string
  remove(id: string): void
}

const source = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

export default function SignupChallenge({ siteKey, onToken }: Props) {
  const { t } = useTranslation('auth')
  const container = useRef<HTMLDivElement>(null)
  const browser = globalThis.window as Window & { turnstile?: Turnstile }
  const [src, setSrc] = useState<string | null>(source)
  // JSX load handlers opt out of React's async script hoisting and deduplication.
  const mount = useCallback(
    (script: HTMLScriptElement | null) => {
      if (!script) return
      let active = true
      let remove: (() => void) | undefined
      function fail() {
        if (!active) return
        onToken(null)
        setSrc(null)
      }
      function render() {
        const api = browser.turnstile
        if (!api || !container.current) return fail()
        try {
          const id = api.render(container.current, {
            sitekey: siteKey,
            size: 'flexible',
            'response-field': false,
            callback: (token: string) => {
              if (active) onToken(token)
            },
            'expired-callback': () => {
              if (active) onToken(null)
            },
            'error-callback': fail,
            retry: 'never',
          })
          remove = () => api.remove(id)
        } catch {
          fail()
        }
      }
      if (browser.turnstile) render()
      else {
        script.addEventListener('load', render, { once: true })
        script.addEventListener('error', fail, { once: true })
      }
      return () => {
        active = false
        script.removeEventListener('load', render)
        script.removeEventListener('error', fail)
        remove?.()
        onToken(null)
      }
    },
    [siteKey, onToken, browser],
  )

  if (!siteKey) return null
  if (!src)
    return (
      <div role="alert">
        {t('Verification unavailable. Try again.')}
        <Button onClick={() => setSrc(browser.turnstile ? source : source + '&retry=' + Date.now())}>
          {t('Retry verification')}
        </Button>
      </div>
    )
  return (
    <>
      <div data-slot="turnstile" ref={container} />
      <script async src={src} ref={mount} />
    </>
  )
}
