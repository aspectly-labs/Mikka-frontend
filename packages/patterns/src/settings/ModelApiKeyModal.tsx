import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type {
  ApiKeyProtocol,
  ApiKeyProvider,
  CreateApiKeyInput,
  ManagedApiKey,
  TestApiKeyInput,
  UpdateApiKeyInput,
} from '@mikka/client'
import { Button, Input, Modal, Textarea } from '@mikka/ui'
import { Notice } from '../controls'
import { apiKeyPresets, apiKeyProtocols, modelKeysApi, providerLabel } from './pluginsClient'
import { Field, PickerField, useAction } from './shared'

const PROTOCOL_LABELS: Record<ApiKeyProtocol, string> = {
  anthropic: 'Anthropic',
  openai: 'OpenAI Chat',
  openai_responses: 'OpenAI Responses',
  gemini: 'Gemini',
}

function parseHeaders(raw: string): Record<string, string> | undefined {
  const out: Record<string, string> = {}
  for (const line of raw.split('\n')) {
    const idx = line.indexOf(':')
    if (idx <= 0) continue
    const k = line.slice(0, idx).trim()
    const v = line.slice(idx + 1).trim()
    if (k && v) out[k] = v
  }
  return Object.keys(out).length ? out : undefined
}

function formatHeaders(headers?: Record<string, string>) {
  return headers
    ? Object.entries(headers)
        .map(([k, v]) => k + ': ' + v)
        .join('\n')
    : ''
}

function parseModels(raw: string): string[] | undefined {
  const items = raw
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean)
  return items.length ? items : undefined
}

type KeyForm = {
  provider: ApiKeyProvider
  name: string
  apiKey: string
  baseUrl: string
  protocol: ApiKeyProtocol
  modelsRaw: string
  headersRaw: string
}

function CustomProviderFields({
  form,
  detectPending,
  patch,
  onDetect,
}: {
  form: KeyForm
  detectPending: boolean
  patch: (next: Partial<KeyForm>) => void
  onDetect: () => void
}) {
  const { t } = useTranslation('settings')
  return (
    <>
      <Field label={t('Base URL')}>
        <Input
          type="url"
          required
          maxLength={500}
          placeholder="https://api.example.com/v1"
          value={form.baseUrl}
          onChange={(e) => patch({ baseUrl: e.currentTarget.value })}
        />
      </Field>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0 flex-1">
          <PickerField
            label={t('Protocol')}
            value={form.protocol}
            items={apiKeyProtocols.map((p) => ({ id: p, label: PROTOCOL_LABELS[p] }))}
            change={(next) => patch({ protocol: next as ApiKeyProtocol })}
          />
        </div>
        <Button
          variant="outline"
          disabled={detectPending || !form.baseUrl.trim() || !form.apiKey.trim()}
          onClick={onDetect}
        >
          {t('Auto-detect')}
        </Button>
      </div>
      <Field label={t('Model IDs')}>
        <Input
          placeholder={t('Comma-separated model IDs')}
          value={form.modelsRaw}
          onChange={(e) => patch({ modelsRaw: e.currentTarget.value })}
        />
      </Field>
      <Field label={t('Custom headers')}>
        <Textarea
          rows={2}
          placeholder={t('One per line: Header: Value')}
          value={form.headersRaw}
          onChange={(e) => patch({ headersRaw: e.currentTarget.value })}
        />
      </Field>
    </>
  )
}

function buildCreateKeyInput(form: KeyForm): CreateApiKeyInput {
  const headers = form.provider === 'custom' ? parseHeaders(form.headersRaw) : undefined
  const models = form.provider === 'custom' ? parseModels(form.modelsRaw) : undefined
  if (form.provider === 'custom') {
    return {
      provider: 'custom',
      name: form.name.trim(),
      apiKey: form.apiKey.trim(),
      baseUrl: form.baseUrl.trim(),
      protocol: form.protocol,
      ...(models ? { models } : {}),
      ...(headers ? { customHeaders: headers } : {}),
    }
  }
  return {
    provider: form.provider,
    apiKey: form.apiKey.trim(),
    ...(form.name.trim() ? { name: form.name.trim() } : {}),
  }
}

function useModelKeyActions(
  workspaceId: string,
  targetScope: 'personal' | 'workspace',
  editing: ManagedApiKey | undefined,
  form: KeyForm,
  invalidateKeys: readonly (readonly unknown[])[],
  onProbe: (msg: string) => void,
  onDetected: (protocol: ApiKeyProtocol, models: string[]) => void,
  onSaved: () => void,
) {
  const { t } = useTranslation('settings')

  const test = useAction(
    () =>
      JSON.stringify([
        'mkey:test',
        form.provider,
        form.name.trim(),
        form.baseUrl.trim(),
        form.protocol,
        form.apiKey.trim(),
        form.modelsRaw.trim(),
        form.headersRaw.trim(),
      ]),
    (_, key) => modelKeysApi.test(buildCreateKeyInput(form) as TestApiKeyInput, workspaceId, key),
    undefined,
    (res) => onProbe(t('Connection valid · {{count, number}} models', { count: res.models.length })),
  )

  const detect = useAction(
    () => JSON.stringify(['mkey:detect', form.baseUrl.trim(), form.apiKey.trim(), form.headersRaw.trim()]),
    (_, key) =>
      modelKeysApi.detectProtocol(
        {
          baseUrl: form.baseUrl.trim(),
          apiKey: form.apiKey.trim(),
          customHeaders: parseHeaders(form.headersRaw),
        },
        workspaceId,
        key,
      ),
    undefined,
    (res) => {
      onDetected(res.protocol, res.models)
      onProbe(
        t('Detected {{protocol}} · {{count, number}} models', {
          protocol: PROTOCOL_LABELS[res.protocol],
          count: res.models.length,
        }),
      )
    },
  )

  const save = useAction(
    () =>
      JSON.stringify([
        'mkey:save',
        editing?.id ?? 'new',
        targetScope,
        form.provider,
        form.name.trim(),
        form.apiKey.trim(),
        form.baseUrl.trim(),
        form.protocol,
        form.modelsRaw.trim(),
        form.headersRaw.trim(),
      ]),
    async (_, key) => {
      if (editing) {
        const headers = form.provider === 'custom' ? parseHeaders(form.headersRaw) : undefined
        const models = form.provider === 'custom' ? parseModels(form.modelsRaw) : undefined
        const patch: UpdateApiKeyInput = {
          name: form.name.trim() || null,
          ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
          ...(form.provider === 'custom'
            ? {
                baseUrl: form.baseUrl.trim(),
                protocol: form.protocol,
                ...(models ? { models } : {}),
                customHeaders: headers ?? null,
              }
            : {}),
        }
        await modelKeysApi.update(editing.id, patch, workspaceId, key)
        return
      }
      await modelKeysApi.create(buildCreateKeyInput(form), workspaceId, targetScope === 'workspace', key)
    },
    invalidateKeys,
    onSaved,
  )

  return { test, detect, save }
}

function BaseKeyFields({
  editing,
  form,
  isCustom,
  patch,
  onClearProbe,
}: {
  editing?: ManagedApiKey
  form: KeyForm
  isCustom: boolean
  patch: (next: Partial<KeyForm>) => void
  onClearProbe: () => void
}) {
  const { t } = useTranslation('settings')
  return (
    <>
      {!editing && (
        <PickerField
          label={t('Provider')}
          value={form.provider}
          items={[
            ...apiKeyPresets.map((p) => ({ id: p, label: providerLabel(p, t) })),
            { id: 'custom', label: t('Custom provider') },
          ]}
          change={(next) => {
            patch({ provider: next as ApiKeyProvider })
            onClearProbe()
          }}
        />
      )}
      <Field label={t('Name', { ns: 'shell' })}>
        <Input
          maxLength={60}
          required={isCustom}
          placeholder={isCustom ? 'OpenRouter' : providerLabel(form.provider, t)}
          value={form.name}
          onChange={(e) => patch({ name: e.currentTarget.value })}
        />
      </Field>
      <Field label={t('API key')}>
        <Input
          type="password"
          autoComplete="off"
          required={!editing}
          minLength={8}
          maxLength={512}
          placeholder={editing ? '••••••••' + editing.last4 : 'sk-…'}
          value={form.apiKey}
          onChange={(e) => {
            patch({ apiKey: e.currentTarget.value })
            onClearProbe()
          }}
        />
      </Field>
    </>
  )
}

export function ModelApiKeyModal({
  workspaceId,
  targetScope,
  editing,
  invalidateKeys,
  close,
}: {
  workspaceId: string
  targetScope: 'personal' | 'workspace'
  editing?: ManagedApiKey
  invalidateKeys: readonly (readonly unknown[])[]
  close: () => void
}) {
  const { t } = useTranslation('settings')
  const [form, setForm] = useState<KeyForm>({
    provider: editing?.provider ?? 'openai',
    name: editing?.name ?? '',
    apiKey: '',
    baseUrl: editing?.baseUrl ?? '',
    protocol: editing?.protocol ?? 'openai',
    modelsRaw: editing?.provider === 'custom' ? editing.models.join(', ') : '',
    headersRaw: formatHeaders(editing?.customHeaders),
  })
  const [probeMessage, setProbeMessage] = useState('')
  const patch = (next: Partial<KeyForm>) => setForm((prev) => ({ ...prev, ...next }))
  const isCustom = form.provider === 'custom'

  const { test, detect, save } = useModelKeyActions(
    workspaceId,
    targetScope,
    editing,
    form,
    invalidateKeys,
    setProbeMessage,
    (protocol, models) =>
      patch({
        protocol,
        ...(!form.modelsRaw.trim() && models.length ? { modelsRaw: models.slice(0, 12).join(', ') } : {}),
      }),
    close,
  )

  const canSave = editing
    ? (!isCustom || Boolean(form.name.trim() && form.baseUrl.trim())) &&
      (!form.apiKey.trim() || form.apiKey.trim().length >= 8)
    : form.apiKey.trim().length >= 8 && (!isCustom || Boolean(form.name.trim() && form.baseUrl.trim()))

  const title = editing
    ? t('Edit', { ns: 'personal' }) + ' · ' + (editing.name || providerLabel(editing.provider, t))
    : targetScope === 'workspace'
      ? t('Add workspace key')
      : t('Add personal key')

  return (
    <Modal title={title} closeLabel={t('Close', { ns: 'shell' })} close={close}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (canSave && !save.isPending) save.mutate(undefined)
        }}
      >
        <BaseKeyFields
          editing={editing}
          form={form}
          isCustom={isCustom}
          patch={patch}
          onClearProbe={() => setProbeMessage('')}
        />
        {isCustom && (
          <CustomProviderFields
            form={form}
            detectPending={detect.isPending}
            patch={patch}
            onDetect={() => detect.mutate(undefined)}
          />
        )}
        {probeMessage && (
          <p role="status" className="text-xs text-status-success">
            {probeMessage}
          </p>
        )}
        <Notice error={test.error ?? detect.error ?? save.error} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            variant="outline"
            disabled={test.isPending || !form.apiKey.trim() || (isCustom && !form.baseUrl.trim())}
            onClick={() => test.mutate(undefined)}
          >
            {t('Test')}
          </Button>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={close}>
              {t('Cancel', { ns: 'common' })}
            </Button>
            <Button type="submit" variant="primary" disabled={!canSave || save.isPending}>
              {editing ? t('Save') : t('Add')}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
