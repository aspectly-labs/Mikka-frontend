import { useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { Submission } from '@mikka/client'
import { X } from 'lucide-react'
import { Icon } from './controls'
import { useConversationPane } from './conversationPaneContext'
import type { Draft } from './Composer'

export function QuotePreview({ quote }: { quote: NonNullable<Submission['quote']> }) {
  const { t } = useTranslation('threads')
  return (
    <blockquote className="min-w-0 flex-1 border-l-2 pl-2 text-xs text-muted-foreground wrap-anywhere">
      <div className="truncate font-medium">
        {quote.label && quote.label + ' · '} {t('Quote v{{version}}', { version: quote.version })}
      </div>
      <div className="max-h-24 overflow-y-auto whitespace-pre-wrap">{quote.text}</div>
    </blockquote>
  )
}

export function BotQuoteDock({
  botId,
  enabled,
  quote,
  edit,
  local,
}: {
  botId: string
  enabled: boolean
  local: boolean
  quote: Submission['quote']
  edit: (patch: Partial<Draft>) => void
}) {
  const { t } = useTranslation('threads')
  const { setQuoteTarget } = useConversationPane()
  const current = useRef(edit)
  useLayoutEffect(() => {
    current.current = edit
  })
  useLayoutEffect(() => {
    if (!setQuoteTarget || !enabled || quote) return
    setQuoteTarget({ botId, add: (value) => current.current({ quote: value }) })
    return () => setQuoteTarget(undefined)
  }, [botId, enabled, quote, setQuoteTarget])
  if (!quote) return null
  return (
    <div className="mb-2 flex items-start gap-2" role="status">
      <QuotePreview quote={quote} />
      {local && <span className="text-xs">{t('This quote requires a cloud model.')}</span>}
      <Icon label={t('Remove quote')} action={() => edit({ quote: undefined })}>
        <X aria-hidden="true" />
      </Icon>
    </div>
  )
}
