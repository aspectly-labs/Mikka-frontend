import { useEffectEvent, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import { readPosition, savePosition } from '@mikka/client'
import { useTranslation } from 'react-i18next'
import { ArrowDown } from 'lucide-react'
import {
  MessageScroller,
  useMessageScroller,
  useMessageScrollerScrollable,
} from '@shadcn/react/message-scroller'
import { Button } from '@mikka/ui'
import { MessageGroup } from './message'

// AI Elements Chat, using the official unstyled scroller with Mikka's UI SDK
// button. Both conversation surfaces use the same viewport and live edge.
export { useMessageScroller, useMessageScrollerScrollable }
export const ConversationItem = MessageScroller.Item

export function ConversationProvider({ children }: { children: ReactNode }) {
  return (
    <MessageScroller.Provider autoScroll defaultScrollPosition="end" scrollEdgeThreshold={24}>
      {children}
    </MessageScroller.Provider>
  )
}

export function ScrollToLatest() {
  const { t } = useTranslation('threads')
  const { end } = useMessageScrollerScrollable()
  const { scrollToEnd } = useMessageScroller()
  if (!end) return null
  return (
    <Button
      variant="icon"
      aria-label={t('Scroll to bottom')}
      title={t('Scroll to bottom')}
      onClick={() => scrollToEnd({ behavior: 'instant' })}
    >
      <ArrowDown aria-hidden="true" />
    </Button>
  )
}

function readingAnchor(viewport: HTMLDivElement): [string, number] | undefined {
  const top = viewport.getBoundingClientRect().top
  for (const message of viewport.querySelectorAll<HTMLElement>(
    '[data-slot="message-list"] > [data-message-id]',
  )) {
    const rect = message.getBoundingClientRect()
    if (rect.bottom > top && message.dataset.messageId) return [message.dataset.messageId, rect.top - top]
  }
}

export function Conversation({
  positionKey,
  label,
  children,
  viewport,
  streaming,
}: {
  positionKey: string
  label: string
  children: ReactNode
  viewport?: RefObject<HTMLDivElement | null>
  streaming?: boolean
}) {
  const local = useRef<HTMLDivElement>(null)
  const log = viewport ?? local
  const { scrollToMessage } = useMessageScroller()
  const { end } = useMessageScrollerScrollable()
  const remember = useEffectEvent((node: HTMLDivElement) => {
    if (node.clientHeight) savePosition(positionKey, end ? readingAnchor(node) : undefined)
  })
  useLayoutEffect(() => {
    const node = log.current!
    const saved = readPosition(positionKey)
    if (saved) scrollToMessage(saved[0], { scrollMargin: saved[1], behavior: 'instant' })
    const save = () => remember(node)
    window.addEventListener('pagehide', save)
    return () => {
      window.removeEventListener('pagehide', save)
      save()
    }
  }, [log, positionKey, scrollToMessage])
  return (
    <MessageScroller.Root data-slot="message-scroller">
      <MessageScroller.Viewport
        data-slot="message-viewport"
        ref={log}
        aria-label={label}
        preserveScrollOnPrepend
      >
        <MessageGroup>
          <MessageScroller.Content data-slot="message-list" aria-busy={streaming}>
            {children}
          </MessageScroller.Content>
        </MessageGroup>
      </MessageScroller.Viewport>
    </MessageScroller.Root>
  )
}
