import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ApiError,
  loadPluginsApi,
  type CreatePersonalMcpInput,
  type Environment,
  type McpAuthHeader,
  type ParseMcpServersResult,
} from '@mikka/client'
import { Button, Input, Modal, SegmentedControl, Textarea } from '@mikka/ui'
import { Notice, useIntentKey } from '../controls'
import { pluginsApi } from './pluginsClient'
import { Field, PickerField } from './shared'

type AddMode = 'remote' | 'stdio' | 'json'
type AddScope = 'personal' | 'workspace'

const TRANSPORT_ITEMS = [
  { id: 'http', label: 'HTTP' },
  { id: 'sse', label: 'SSE' },
]
const AUTH_HEADER_NAMES = ['Authorization', 'X-API-Key', 'API-Key', 'X-Auth-Token'] as const

function parseLinesMap(raw: string, sep: '=' | ':'): Record<string, string> | undefined {
  const out: Record<string, string> = {}
  for (const rawLine of raw.split('\n')) {
    const line = rawLine.trim()
    const idx = line.indexOf(sep)
    if (idx <= 0) continue
    const key = line.slice(0, idx).trim()
    const val = line.slice(idx + 1).trim()
    if (key && val) out[key] = val
  }
  return Object.keys(out).length ? out : undefined
}

type FormState = {
  name: string
  url: string
  transport: 'http' | 'sse'
  serverKey: string
  environmentId: string
  authName: string
  authValue: string
  headersRaw: string
  command: string
  argsRaw: string
  cwd: string
  envRaw: string
  jsonRaw: string
}

function resolveRemoteCredentials(form: FormState): {
  auth?: McpAuthHeader
  headers?: Record<string, string>
  conflict: boolean
} {
  const headers = parseLinesMap(form.headersRaw, ':')
  const hasAuth = form.authName !== 'none' && Boolean(form.authValue.trim())
  if (!hasAuth) return { headers, conflict: false }
  const auth: McpAuthHeader = { name: form.authName as McpAuthHeader['name'], value: form.authValue.trim() }
  if (!headers) return { auth, conflict: false }
  const target = auth.name.toLowerCase()
  if (Object.keys(headers).some((k) => k.toLowerCase() === target)) return { conflict: true }
  return { headers: { ...headers, [auth.name]: auth.value }, conflict: false }
}

function RemoteMcpFields(p: {
  scope: AddScope
  environments: Environment[]
  form: FormState
  authConflict: boolean
  patch: (next: Partial<FormState>) => void
}) {
  const { scope, environments, form, authConflict, patch } = p
  const { t } = useTranslation('settings')
  return (
    <>
      <Field label={t('Name', { ns: 'shell' })}>
        <Input
          name="mcpName"
          required
          maxLength={80}
          placeholder="GitHub MCP"
          value={form.name}
          onChange={(e) => patch({ name: e.currentTarget.value })}
        />
      </Field>
      <Field label={t('Server URL')}>
        <Input
          type="url"
          name="mcpUrl"
          required
          placeholder="https://mcp.example.com/sse"
          value={form.url}
          onChange={(e) => patch({ url: e.currentTarget.value })}
        />
      </Field>
      <PickerField
        label={t('Transport')}
        value={form.transport}
        items={TRANSPORT_ITEMS}
        change={(v) => patch({ transport: v as 'http' | 'sse' })}
      />
      {scope === 'workspace' && (
        <>
          <Field label={t('Server key')}>
            <Input
              name="serverKey"
              maxLength={40}
              placeholder="sentry"
              value={form.serverKey}
              onChange={(e) => patch({ serverKey: e.currentTarget.value })}
            />
          </Field>
          <PickerField
            label={t('Environment')}
            value={form.environmentId}
            items={[
              { id: 'all', label: t('All environments') },
              ...environments.map((env) => ({ id: env.id, label: env.name })),
            ]}
            change={(v) => patch({ environmentId: v })}
          />
        </>
      )}
      <PickerField
        label={t('Auth header')}
        value={form.authName}
        items={[{ id: 'none', label: t('None') }, ...AUTH_HEADER_NAMES.map((id) => ({ id, label: id }))]}
        change={(v) => patch({ authName: v })}
      />
      {form.authName !== 'none' && (
        <Field label={t('Auth value')}>
          <Input
            type="password"
            required
            autoComplete="off"
            value={form.authValue}
            onChange={(e) => patch({ authValue: e.currentTarget.value })}
          />
        </Field>
      )}
      <Field label={t('Custom headers')}>
        <Textarea
          rows={2}
          placeholder={t('One per line: Header: Value')}
          value={form.headersRaw}
          onChange={(e) => patch({ headersRaw: e.currentTarget.value })}
        />
      </Field>
      {authConflict && (
        <p role="alert" className="text-xs text-destructive">
          {t('Duplicate auth header in custom headers')}
        </p>
      )}
    </>
  )
}

function StdioMcpFields({ form, patch }: { form: FormState; patch: (next: Partial<FormState>) => void }) {
  const { t } = useTranslation('settings')
  return (
    <>
      <Field label={t('Name', { ns: 'shell' })}>
        <Input
          name="mcpName"
          required
          maxLength={80}
          placeholder="Filesystem MCP"
          value={form.name}
          onChange={(e) => patch({ name: e.currentTarget.value })}
        />
      </Field>
      <Field label={t('Command')}>
        <Input
          name="mcpCommand"
          required
          placeholder="npx"
          value={form.command}
          onChange={(e) => patch({ command: e.currentTarget.value })}
        />
      </Field>
      <Field label={t('Arguments')}>
        <Input
          name="mcpArgs"
          placeholder="-y @modelcontextprotocol/server-filesystem /tmp"
          value={form.argsRaw}
          onChange={(e) => patch({ argsRaw: e.currentTarget.value })}
        />
      </Field>
      <Field label={t('Working directory')}>
        <Input name="mcpCwd" value={form.cwd} onChange={(e) => patch({ cwd: e.currentTarget.value })} />
      </Field>
      <Field label={t('Environment variables')}>
        <Textarea
          rows={2}
          placeholder={t('One per line: KEY=VALUE')}
          value={form.envRaw}
          onChange={(e) => patch({ envRaw: e.currentTarget.value })}
        />
      </Field>
    </>
  )
}

function JsonImportFields({
  jsonRaw,
  parsed,
  onChange,
}: {
  jsonRaw: string
  parsed: ParseMcpServersResult | null
  onChange: (value: string) => void
}) {
  const { t } = useTranslation('settings')
  const errorText =
    parsed && !parsed.ok
      ? parsed.reason === 'empty'
        ? t('No servers found in JSON')
        : parsed.reason === 'too_many'
          ? t('Too many servers (max 20)')
          : parsed.reason === 'invalid_entry'
            ? t('Invalid server entry: {{name}}', { name: parsed.entry ?? '' })
            : t('Invalid JSON format')
      : ''
  return (
    <div className="flex flex-col gap-2">
      <Field label={t('Paste mcpServers JSON')}>
        <Textarea
          rows={6}
          placeholder={'{\n  "mcpServers": {\n    "docs": { "url": "https://mcp.example.com/mcp" }\n  }\n}'}
          value={jsonRaw}
          onChange={(e) => onChange(e.currentTarget.value)}
        />
      </Field>
      {errorText && (
        <p role="alert" className="text-xs text-destructive">
          {errorText}
        </p>
      )}
      {parsed?.ok && (
        <p role="status" className="text-xs text-status-success">
          {t('MCP servers · {{count, number}}', { count: parsed.servers.length })}
        </p>
      )}
    </div>
  )
}

async function submitAddMcp(
  scope: AddScope,
  mode: AddMode,
  workspaceId: string,
  form: FormState,
  key: string,
) {
  if (mode === 'json') {
    const { parseMcpServersJson } = await loadPluginsApi()
    const res = parseMcpServersJson(form.jsonRaw)
    if (!res.ok) throw new ApiError(400, res.reason)
    for (let idx = 0; idx < res.servers.length; idx++) {
      await pluginsApi.createPersonalMcp(res.servers[idx], key + ':' + String(idx))
    }
    return
  }
  if (mode === 'stdio') {
    const env = parseLinesMap(form.envRaw, '=')
    const input: CreatePersonalMcpInput = {
      name: form.name.trim(),
      transport: 'stdio',
      command: form.command.trim(),
      args: form.argsRaw
        .split(/\s+/)
        .map((s) => s.trim())
        .filter(Boolean),
      ...(form.cwd.trim() ? { cwd: form.cwd.trim() } : {}),
      ...(env ? { env } : {}),
      enabled: true,
    }
    await pluginsApi.createPersonalMcp(input, key)
    return
  }
  const { auth, headers, conflict } = resolveRemoteCredentials(form)
  if (conflict) throw new ApiError(400, 'duplicate_auth_header')
  const remoteBase = {
    name: form.name.trim(),
    url: form.url.trim(),
    transport: form.transport,
    enabled: true,
    ...(auth ? { auth } : {}),
    ...(headers ? { headers } : {}),
  }
  if (scope === 'workspace') {
    await pluginsApi.createWorkspaceMcp(
      workspaceId,
      {
        ...remoteBase,
        ...(form.serverKey.trim() ? { serverKey: form.serverKey.trim() } : {}),
        environmentId: form.environmentId === 'all' ? null : form.environmentId,
      },
      key,
    )
    return
  }
  await pluginsApi.createPersonalMcp(remoteBase, key)
}

const EMPTY_MCP_FORM: FormState = {
  name: '',
  url: '',
  transport: 'http',
  serverKey: '',
  environmentId: 'all',
  authName: 'none',
  authValue: '',
  headersRaw: '',
  command: '',
  argsRaw: '',
  cwd: '',
  envRaw: '',
  jsonRaw: '',
}

export function McpAddModal(p: {
  workspaceId: string
  canAddWorkspace: boolean
  environments: Environment[]
  invalidateKeys: readonly (readonly unknown[])[]
  close: () => void
}) {
  const { workspaceId, canAddWorkspace, environments, invalidateKeys, close } = p
  const { t } = useTranslation('settings')
  const client = useQueryClient()
  const intents = useIntentKey()
  const [scope, setScope] = useState<AddScope>('personal')
  const [mode, setMode] = useState<AddMode>('remote')
  const [form, setForm] = useState<FormState>(EMPTY_MCP_FORM)

  const patch = (next: Partial<FormState>) => setForm((prev) => ({ ...prev, ...next }))
  const effectiveMode: AddMode = scope === 'workspace' ? 'remote' : mode
  const parser = useQuery({
    queryKey: ['pluginsApiMod'],
    queryFn: loadPluginsApi,
    enabled: effectiveMode === 'json',
    staleTime: Infinity,
  })
  const parsedJson =
    effectiveMode === 'json' && form.jsonRaw.trim() && parser.data
      ? parser.data.parseMcpServersJson(form.jsonRaw)
      : null
  const authConflict = effectiveMode === 'remote' && resolveRemoteCredentials(form).conflict
  const intent = () => JSON.stringify(['mcp:add', scope, effectiveMode, form])

  const save = useMutation({
    mutationFn: () => submitAddMcp(scope, effectiveMode, workspaceId, form, intents.keyFor(intent())),
    onSuccess: () => {
      intents.clear(intent())
      close()
    },
    onSettled: () => {
      for (const queryKey of invalidateKeys) void client.invalidateQueries({ queryKey })
    },
  })

  const canSubmit =
    effectiveMode === 'json'
      ? Boolean(parsedJson?.ok)
      : effectiveMode === 'stdio'
        ? Boolean(form.name.trim() && form.command.trim())
        : Boolean(
            form.name.trim() &&
            form.url.trim() &&
            (form.authName === 'none' || form.authValue.trim()) &&
            !authConflict,
          )

  return (
    <Modal title={t('Add MCP server')} closeLabel={t('Close', { ns: 'shell' })} close={close}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          if (canSubmit && !save.isPending) save.mutate()
        }}
      >
        {canAddWorkspace && (
          <PickerField
            label={t('Scope')}
            value={scope}
            items={[
              { id: 'personal', label: t('Personal') },
              { id: 'workspace', label: t('Workspace', { ns: 'personal' }) },
            ]}
            change={(v) => setScope(v as AddScope)}
          />
        )}
        {scope === 'personal' && (
          <SegmentedControl
            label={t('Mode')}
            value={mode}
            onValueChange={(next) => setMode(next as AddMode)}
            options={[
              { value: 'remote', label: t('Remote') },
              { value: 'stdio', label: t('STDIO') },
              { value: 'json', label: t('Import JSON') },
            ]}
          />
        )}
        {effectiveMode === 'remote' && (
          <RemoteMcpFields
            scope={scope}
            environments={environments}
            form={form}
            authConflict={authConflict}
            patch={patch}
          />
        )}
        {effectiveMode === 'stdio' && <StdioMcpFields form={form} patch={patch} />}
        {effectiveMode === 'json' && (
          <JsonImportFields
            jsonRaw={form.jsonRaw}
            parsed={parsedJson}
            onChange={(v) => patch({ jsonRaw: v })}
          />
        )}
        <Notice error={save.error} />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={close}>
            {t('Cancel', { ns: 'common' })}
          </Button>
          <Button type="submit" variant="primary" disabled={!canSubmit || save.isPending}>
            {effectiveMode === 'json' ? t('Import') : t('Add')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
