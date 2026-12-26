import { useLayoutEffect } from 'react'

// Electron ships the same local card as its standalone network failure page.
// A bundled retry reads the account again without navigating away from the app.
export function DesktopOffline({ card, retry }: { card: ShadowRoot; retry: () => void }) {
  useLayoutEffect(() => {
    const lang = /^zh\b/i.test(navigator.language) ? 'zh-CN' : 'en'
    const copy = card.getElementById(lang)!.dataset
    const network = !navigator.onLine
    const link = card.getElementById('retry')!
    const status = card.getElementById('status')!
    card.host.setAttribute('lang', lang)
    card.getElementById('title')!.textContent = network ? copy.network! : copy.server!
    card.getElementById('icon-network')!.toggleAttribute('hidden', !network)
    card.getElementById('icon-server')!.toggleAttribute('hidden', network)
    status.textContent = copy.waiting!
    link.textContent = copy.retry!
    const click = (event: Event) => {
      event.preventDefault()
      status.textContent = copy.reconnecting!
      retry()
    }
    link.addEventListener('click', click)
    card.host.removeAttribute('hidden')
    return () => {
      card.host.setAttribute('hidden', '')
      link.removeEventListener('click', click)
    }
  }, [card, retry])
  return null
}
