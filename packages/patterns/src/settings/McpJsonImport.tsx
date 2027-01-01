import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { McpImportSummary, ParseMcpServersResult } from '@mikka/client'
import { Button, Input, Textarea } from '@mikka/ui'
import { Field } from './shared'

export function JsonImportFields({
  raw,
  parsed,
  change,
}: {
  raw: string
  parsed: ParseMcpServersResult | null
  change: (value: string) => void
}) {
  const { t } = useTranslation('settings')
  const [file, setFile] = useState<File | null>(null)
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState('')
  async function read(input: HTMLInputElement) {
    const next = input.files?.[0]
    change('')
    setError('')
    setFile(next ?? null)
    if (!next) return
    if (next.size > 64_000) return setError(t('Maximum file size: 64 KB'))
    try {
      const text = await next.text()
      if (!input.isConnected || input.files?.[0] !== next) return
      if (!text.trim()) return setError(t('No servers found in JSON'))
      change(text)
    } catch {
      if (input.isConnected && input.files?.[0] === next) setError(t('Could not read the file'))
    }
  }
  const issue =
    parsed &&
    !parsed.ok &&
    {
      empty: t('No servers found in JSON'),
      invalid_json: t('Invalid JSON format'),
      too_many: t('Import up to 50 servers'),
      too_large: t('Maximum file size: 64 KB'),
      invalid_entry: t('Invalid server entry: {{name}}', { name: parsed.entry ?? '' }),
      local_only: t('STDIO requires personal scope'),
    }[parsed.reason]
  return (
    <>
      <Field label=".mcp.json">
        <Input
          key={revision}
          type="file"
          accept=".json,application/json"
          onChange={(e) => void read(e.currentTarget)}
        />
      </Field>
      {file ? (
        <Button
          variant="outline"
          onClick={() => {
            setRevision((value) => value + 1)
            setFile(null)
            setError('')
            change('')
          }}
        >
          {t('Remove file')}
        </Button>
      ) : (
        <Field label={t('Paste mcpServers JSON')}>
          <Textarea
            rows={5}
            autoComplete="off"
            spellCheck={false}
            value={raw}
            placeholder={'{"mcpServers":{"docs":{"url":"https://mcp.example.com/mcp"}}}'}
            onChange={(e) => change(e.currentTarget.value)}
          />
        </Field>
      )}
      {(error || issue) && (
        <p role="alert" className="text-xs text-destructive wrap-anywhere">
          {error || issue}
        </p>
      )}
      {parsed?.ok && (
        <p role="status" className="text-xs text-muted-foreground wrap-anywhere">
          {parsed.servers.map((s) => s.name).join(' · ')}
        </p>
      )}
    </>
  )
}

export function ImportSummary({
  result,
  close,
  edit,
}: {
  result: McpImportSummary
  close: () => void
  edit: () => void
}) {
  const { t } = useTranslation('settings')
  return (
    <div className="flex flex-col gap-3 text-sm wrap-anywhere">
      <p role="status">
        {t('Imported · {{count, number}}', { count: result.imported.length })}
        {result.imported.length > 0 && (
          <span className="block text-muted-foreground">
            {result.imported.map((s) => s.name).join(' · ')}
          </span>
        )}
      </p>
      {result.skipped.length > 0 && (
        <p>
          {t('Skipped existing servers')} · {result.skipped.map((s) => s.name).join(' · ')}
        </p>
      )}
      {result.rejected.map(({ name, reason }) => (
        <p key={name} role="alert" className="text-destructive">
          {name} ·{' '}
          {reason === 'invalidServerConfig'
            ? t('Check server configuration')
            : reason === 'mcpLimitReached'
              ? t('MCP server limit reached')
              : t('Import failed')}
        </p>
      ))}
      <Button variant="primary" onClick={result.rejected.length ? edit : close}>
        {result.rejected.length ? t('Edit JSON') : t('Close', { ns: 'shell' })}
      </Button>
    </div>
  )
}
