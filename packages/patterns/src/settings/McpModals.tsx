import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api } from '@mikka/client'
import { Button, Input, Modal } from '@mikka/ui'
import { Notice } from '../controls'
import { Field, PickerField, useAction } from './shared'

const MCP_TRANSPORT_ITEMS = [
  { id: 'http', label: 'HTTP' },
  { id: 'sse', label: 'SSE' },
]

export function AddMcpModal({
  keys,
  close,
}: {
  keys: readonly [readonly unknown[], readonly unknown[]]
  close: () => void
}) {
  const { t } = useTranslation('settings')
  const [mcpName, setMcpName] = useState('')
  const [mcpUrl, setMcpUrl] = useState('')
  const [mcpTransport, setMcpTransport] = useState<'http' | 'sse'>('http')

  const createMcp = useAction(
    () => 'mcp:c:' + mcpName.trim() + ':' + mcpUrl.trim() + ':' + mcpTransport,
    (_, key) =>
      api.createMcpServer(
        { name: mcpName.trim(), url: mcpUrl.trim(), transport: mcpTransport, enabled: true },
        key,
      ),
    keys,
    () => {
      setMcpName('')
      setMcpUrl('')
      close()
    },
  )

  return (
    <Modal title={t('Add personal MCP server')} closeLabel={t('Close', { ns: 'shell' })} close={close}>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (mcpName.trim() && mcpUrl.trim() && !createMcp.isPending) createMcp.mutate(undefined)
        }}
      >
        <Field label={t('Name', { ns: 'shell' })}>
          <Input
            name="mcpName"
            required
            maxLength={80}
            placeholder="GitHub MCP"
            value={mcpName}
            onChange={(e) => setMcpName(e.currentTarget.value)}
          />
        </Field>
        <Field label={t('Server URL')}>
          <Input
            type="url"
            name="mcpUrl"
            required
            placeholder="https://mcp.example.com/sse"
            value={mcpUrl}
            onChange={(e) => setMcpUrl(e.currentTarget.value)}
          />
        </Field>
        <PickerField
          label={t('Transport')}
          value={mcpTransport}
          items={MCP_TRANSPORT_ITEMS}
          change={(v) => setMcpTransport(v as 'http' | 'sse')}
        />
        <Notice error={createMcp.error} />
        <Button type="submit" variant="primary" disabled={createMcp.isPending}>
          {t('Add')}
        </Button>
      </form>
    </Modal>
  )
}
