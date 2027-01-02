import {
  createContext,
  useContext,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { readPosition, savePosition } from '@mikka/client'
import { useTranslation } from 'react-i18next'
import { ArrowDown } from 'lucide-react'
import {
  MessageScroller,
  useMessageScroller,
  useMessageScrollerScrollable,
} from '@shadcn/react/message-scroller'
import { Button } from '@mikka/ui'
import { Notice } from '../controls'
import { MessageGroup } from './message'

// AI Elements Chat, using the official unstyled scroller with Mikka's UI SDK
// button. Both conversation surfaces use the same viewport and live edge.
export { useMessageScrollerScrollable }
export const ConversationItem = MessageScroller.Item

const CancelRestore = createContext<RefObject<(() => void) | null> | null>(null)

export function ConversationProvider({ children }: { children: ReactNode }) {
  const cancel = useRef<(() => void) | null>(null)
  return (
    <MessageScroller.Provider autoScroll defaultScrollPosition="end" scrollEdgeThreshold={24}>
      <CancelRestore value={cancel}>{children}</CancelRestore>
    </MessageScroller.Provider>
  )
}

export function useScrollToLatest() {
  const cancel = useContext(CancelRestore)!
  const { scrollToEnd } = useMessageScroller()
  return () => {
    cancel.current?.()
    scrollToEnd({ behavior: 'instant' })
  }
}

export function ScrollToLatest() {
  const { t } = useTranslation('threads')
  const { end } = useMessageScrollerScrollable()
  const scrollToLatest = useScrollToLatest()
  if (!end) return null
  return (
    <Button
      variant="icon"
      aria-label={t('Scroll to bottom')}
      title={t('Scroll to bottom')}
      onClick={scrollToLatest}
    >
      <ArrowDown aria-hidden="true" />
    </Button>
  )
}

function readingAnchor(viewport: HTMLDivElement): [string, number] | undefined {
  const top = viewport.getBoundingClientRect().top
  for (const message of viewport.querySelectorAll<HTMLElement>(
    '[data-slot="message-list"] > [data-message-id]:not([data-message-id="older"], [data-message-id="error"])',
  )) {
    const rect = message.getBoundingClientRect()
    if (rect.bottom > top && message.dataset.messageId) return [message.dataset.messageId, rect.top - top]
  }
}

function navigatesHistory(event: KeyboardEvent<HTMLDivElement>) {
  return (
    ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(event.key) ||
    (event.key === ' ' && event.target === event.currentTarget)
  )
}

export function Conversation({
  positionKey,
  label,
  children,
  onReady,
  earlier,
  streaming,
}: {
  positionKey: string
  label: string
  children: ReactNode
  onReady?: (node: HTMLDivElement | null) => void
  earlier: { cursor?: string; loading: boolean; error: Error | null; load: () => void }
  streaming?: boolean
}) {
  const { t } = useTranslation('threads')
  const log = useRef<HTMLDivElement>(null)
  const [saved, setSaved] = useState(() => readPosition(positionKey))
  const requested = useRef(new Set<string>())
  const restoring = useRef(Boolean(saved))
  const retryAtStart = useRef(false)
  const { scrollToMessage, scrollToStart } = useMessageScroller()
  const { end } = useMessageScrollerScrollable()
  const cancel = () => setSaved(undefined)
  useImperativeHandle(useContext(CancelRestore), () => cancel)
  const restore = useEffectEvent(() => {
    if (!saved || earlier.loading) return
    if (scrollToMessage(saved[0], { scrollMargin: saved[1], behavior: 'instant' })) return cancel()
    const { cursor, error, load } = earlier
    if (error) {
      // Keep the saved position and expose the manual retry without acknowledging newer messages.
      scrollToStart({ behavior: 'instant' })
      retryAtStart.current = true
      return
    }
    retryAtStart.current = false
    // Bound automatic history reads even if the message was deleted or a cursor repeats.
    if (!cursor || requested.current.has(cursor) || requested.current.size >= 10) return cancel()
    requested.current.add(cursor)
    load()
  })
  useLayoutEffect(() => {
    // Let the scroller finish its prepend adjustment before jumping to the saved message.
    if (!saved || earlier.loading) return
    const node = log.current!
    let frame: number
    const schedule = () => {
      if (node.querySelector('[data-slot="markdown-placeholder"]')) return
      observer.disconnect()
      frame = requestAnimationFrame(restore)
    }
    // A lazy Markdown placeholder is shorter than the recorded offset inside a long reply.
    const observer = new MutationObserver(schedule)
    observer.observe(node, { childList: true, subtree: true })
    schedule()
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [saved, earlier.cursor, earlier.loading, earlier.error])
  const remember = useEffectEvent((node: HTMLDivElement) => {
    if (node.clientHeight) savePosition(positionKey, end ? readingAnchor(node) : undefined)
  })
  useLayoutEffect(() => {
    const node = log.current!
    if (saved) return
    // The scroller publishes its edge on the frame after scrollToMessage.
    const frame = restoring.current ? requestAnimationFrame(() => onReady?.(node)) : undefined
    if (!restoring.current) onReady?.(node)
    const save = () => remember(node)
    window.addEventListener('pagehide', save)
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame)
      onReady?.(null)
      window.removeEventListener('pagehide', save)
      save()
    }
  }, [saved, onReady, positionKey])
  return (
    <MessageScroller.Root data-slot="message-scroller">
      <MessageScroller.Viewport
        data-slot="message-viewport"
        ref={log}
        aria-label={label}
        onScroll={(event) => {
          // The library can publish the bottom edge before the corresponding DOM scroll.
          if (saved && earlier.error && retryAtStart.current && event.currentTarget.scrollTop > 0) cancel()
        }}
        onWheel={saved && cancel}
        onTouchMove={saved && cancel}
        onKeyDown={
          saved &&
          ((event) => {
            if (navigatesHistory(event)) cancel()
          })
        }
        preserveScrollOnPrepend
      >
        <MessageGroup>
          <MessageScroller.Content data-slot="message-list" aria-busy={streaming}>
            {earlier.cursor && (
              <ConversationItem messageId="older">
                <Button disabled={earlier.loading} onClick={earlier.load}>
                  {t('Load earlier messages')}
                </Button>
              </ConversationItem>
            )}
            {earlier.error && (
              <ConversationItem messageId="error">
                <Notice error={earlier.error} />
              </ConversationItem>
            )}
            {children}
          </MessageScroller.Content>
        </MessageGroup>
      </MessageScroller.Viewport>
    </MessageScroller.Root>
  )
}
