import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, loadPluginsApi, type CreatePersonalMcpInput, type McpAuthHeader } from '@mikka/client'
import { Button, Input, Modal, SegmentedControl, Textarea } from '@mikka/ui'
import { Notice } from '../controls'
import { JsonImportFields, ImportSummary } from './McpJsonImport'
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
  form: FormState
  authConflict: boolean
  patch: (next: Partial<FormState>) => void
}) {
  const { scope, form, authConflict, patch } = p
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
        <Field label={t('Server key')}>
          <Input
            name="serverKey"
            maxLength={40}
            placeholder="sentry"
            value={form.serverKey}
            onChange={(e) => patch({ serverKey: e.currentTarget.value })}
          />
        </Field>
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

async function submitAddMcp(
  scope: AddScope,
  mode: 'stdio' | 'remote',
  workspaceId: string,
  form: FormState,
  key: string,
) {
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
  authName: 'none',
  authValue: '',
  headersRaw: '',
  command: '',
  argsRaw: '',
  cwd: '',
  envRaw: '',
  jsonRaw: '',
}

function McpSourceChoice({
  scope,
  mode,
  canAddWorkspace,
  change,
}: {
  scope: AddScope
  mode: AddMode
  canAddWorkspace: boolean
  change: (scope: AddScope, mode: AddMode) => void
}) {
  const { t } = useTranslation('settings')
  return (
    <>
      {(canAddWorkspace || scope === 'workspace') && (
        <PickerField
          label={t('Scope')}
          value={scope}
          items={[
            { id: 'personal', label: t('Personal') },
            { id: 'workspace', label: t('Workspace', { ns: 'personal' }), disabled: !canAddWorkspace },
          ]}
          change={(next) => {
            if (scope === next) return
            change(next as AddScope, mode === 'stdio' ? 'remote' : mode)
          }}
        />
      )}
      <SegmentedControl
        label={t('Mode')}
        value={mode}
        onValueChange={(next) => {
          if (mode === next) return
          change(scope, next as AddMode)
        }}
        options={[
          { value: 'remote', label: t('Remote') },
          ...(scope === 'personal' ? [{ value: 'stdio', label: t('STDIO') }] : []),
          { value: 'json', label: t('Import JSON') },
        ]}
      />
    </>
  )
}

export function McpAddModal({
  workspaceId,
  canAddWorkspace,
  invalidateKeys,
  close,
}: {
  workspaceId: string
  canAddWorkspace: boolean
  invalidateKeys: readonly (readonly unknown[])[]
  close: () => void
}) {
  const { t } = useTranslation('settings')
  const client = useQueryClient()
  const [scope, setScope] = useState<AddScope>('personal')
  const [mode, setMode] = useState<AddMode>('remote')
  const [form, setForm] = useState<FormState>(EMPTY_MCP_FORM)
  const [intent, setIntent] = useState(() => crypto.randomUUID())
  const parser = useQuery({
    queryKey: ['pluginsApiMod'],
    queryFn: loadPluginsApi,
    enabled: mode === 'json',
    staleTime: Infinity,
  })
  const parsed =
    mode === 'json' && form.jsonRaw.trim() && parser.data
      ? parser.data.parseMcpServersJson(form.jsonRaw, scope)
      : null
  const authConflict = mode === 'remote' && resolveRemoteCredentials(form).conflict
  const save = useMutation({
    gcTime: 0,
    mutationFn: async () => {
      if (mode !== 'json') return submitAddMcp(scope, mode, workspaceId, form, intent)
      if (!parsed?.ok || !parser.data) throw new ApiError(400, 'invalid_json')
      return parser.data.pluginsApi.importMcpServers(
        scope === 'workspace' ? workspaceId : null,
        parsed.servers,
        intent,
      )
    },
    onSuccess: (summary) => {
      if (!summary?.rejected.length) setForm(EMPTY_MCP_FORM)
      if (!summary) close()
    },
    onSettled: () => {
      for (const queryKey of invalidateKeys) void client.invalidateQueries({ queryKey })
    },
  })
  const patch = (next: Partial<FormState>) => {
    save.reset()
    setIntent(crypto.randomUUID())
    setForm((prev) => ({ ...prev, ...next }))
  }
  const canSubmit =
    (scope === 'personal' || canAddWorkspace) &&
    (mode === 'json'
      ? parsed?.ok
      : mode === 'stdio'
        ? form.name.trim() && form.command.trim()
        : form.name.trim() &&
          form.url.trim() &&
          (form.authName === 'none' || form.authValue.trim()) &&
          !authConflict)

  return (
    <Modal title={t('Add MCP server')} closeLabel={t('Close', { ns: 'shell' })} close={close}>
      {save.data ? (
        <ImportSummary result={save.data} close={close} edit={() => patch({})} />
      ) : (
        <form
          className="flex flex-col gap-3"
          inert={save.isPending}
          onSubmit={(event) => {
            event.preventDefault()
            if (canSubmit && !save.isPending) save.mutate()
          }}
        >
          <McpSourceChoice
            scope={scope}
            mode={mode}
            canAddWorkspace={canAddWorkspace}
            change={(nextScope, nextMode) => {
              setScope(nextScope)
              setMode(nextMode)
              patch(EMPTY_MCP_FORM)
            }}
          />
          {mode === 'remote' && (
            <RemoteMcpFields scope={scope} form={form} authConflict={authConflict} patch={patch} />
          )}
          {mode === 'stdio' && <StdioMcpFields form={form} patch={patch} />}
          {mode === 'json' && (
            <>
              <JsonImportFields
                key={scope}
                raw={form.jsonRaw}
                parsed={parsed}
                change={(jsonRaw) => patch({ jsonRaw })}
              />
              <Notice error={parser.error} retry={parser.refetch} />
            </>
          )}
          <Notice error={save.error} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={close}>
              {t('Cancel', { ns: 'common' })}
            </Button>
            <Button type="submit" variant="primary" disabled={!canSubmit || save.isPending}>
              {mode === 'json' ? t('Import') : t('Add')}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  )
}
