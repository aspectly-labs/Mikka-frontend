import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Modal, Textarea } from '@mikka/ui'
import { useConversationPane } from './conversationPaneContext'
import type { ArtifactDetailState } from './useArtifactEditor'

export function ArtifactQuoteAction({ s, close }: { s: ArtifactDetailState; close?: () => void }) {
  const { t } = useTranslation('threads')
  const { quoteTarget, account, closeDrawer } = useConversationPane()
  const [open, setOpen] = useState(false)
  const [selection, setSelection] = useState('')
  const { detail, selectedVersion, text } = s
  if (
    !quoteTarget ||
    !account ||
    !detail ||
    detail.botId !== quoteTarget.botId ||
    detail.live?.ownerId !== account.currentAccountId ||
    detail.live.workspaceId !== account.workspace.id ||
    detail.engine !== 'native' ||
    !selectedVersion ||
    !text?.trim() ||
    s.ui.editing
  )
    return null
  const excerpt = open ? selection || text.replace(/\r\n?/g, '\n') : ''
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setSelection('')
          setOpen(true)
        }}
      >
        {t('Quote in chat')}
      </Button>
      {open && (
        <Modal
          title={t('Quote v{{version}}', { version: selectedVersion })}
          closeLabel={t('Close', { ns: 'shell' })}
          close={() => setOpen(false)}
        >
          <div
            onSelect={(event) => {
              const input = event.target
              if (input instanceof HTMLTextAreaElement)
                setSelection(input.value.slice(input.selectionStart, input.selectionEnd))
            }}
          >
            <Textarea readOnly rows={10} value={text} aria-label={t('Selected text')} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span role="status" className="text-xs text-muted-foreground">
              {excerpt.length > 2000 ? t('Select up to 2,000 characters') : excerpt.length + ' / 2000'}
            </span>
            <Button
              disabled={!excerpt.trim() || excerpt.length > 2000}
              onClick={() => {
                quoteTarget.add({
                  artifactId: detail.id,
                  version: selectedVersion,
                  kind: 'text',
                  text: excerpt,
                  label: detail.title.slice(0, 200),
                })
                setOpen(false)
                close?.()
                closeDrawer?.()
              }}
            >
              {selection ? t('Add quote') : t('Quote whole document')}
            </Button>
          </div>
        </Modal>
      )}
    </>
  )
}
