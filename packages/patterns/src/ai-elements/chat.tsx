import type { ReactNode, Ref } from 'react'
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

export function Conversation({
  label,
  children,
  viewport,
  streaming,
}: {
  label: string
  children: ReactNode
  viewport?: Ref<HTMLDivElement>
  streaming?: boolean
}) {
  return (
    <MessageScroller.Root data-slot="message-scroller">
      <MessageScroller.Viewport
        data-slot="message-viewport"
        ref={viewport}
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
