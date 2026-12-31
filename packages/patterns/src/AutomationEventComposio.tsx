import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ComposioAccount, ComposioTriggerItem } from '@mikka/client'
import { Input, Picker, Switch } from '@mikka/ui'
import { Blocks, ChevronDown } from 'lucide-react'
import { Notice } from './controls'
import { Field, PickerField } from './settings/shared'
import {
  extractTriggerConfigFields,
  humanizeSlug,
  splitCsv,
  type TriggerEventDraft,
} from './AutomationTriggerModel'

export type ComposioSourceMeta = {
  accounts: ComposioAccount[]
  triggers: ComposioTriggerItem[]
  configured: boolean
  webhookConfigured: boolean
  loading: boolean
  error: unknown
  retry: () => void
}

type PatchEvent = (diff: Partial<TriggerEventDraft>) => void

function ComposioStatus(p: { text: string; live?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <Blocks aria-hidden="true" />
      {p.live ? (
        <span role="status" className="text-xs text-muted-foreground">
          {p.text}
        </span>
      ) : (
        <span className="text-xs text-muted-foreground">{p.text}</span>
      )}
    </div>
  )
}

export function ComposioSentenceRow(p: {
  row: TriggerEventDraft
  meta: ComposioSourceMeta
  disabled?: boolean
  patch: PatchEvent
}) {
  const { t } = useTranslation('planning')
  const { row, meta, patch } = p
  if (meta.loading) return <ComposioStatus live text={t('Loading…')} />
  if (meta.error) return <Notice error={meta.error} retry={meta.retry} />
  if (!meta.configured || (!meta.accounts.length && !row.toolkit))
    return <ComposioStatus text={t('Connect in Settings')} />
  if (!meta.webhookConfigured) return <ComposioStatus text={t('App triggers unavailable')} />
  const toolkitNames = new Map(meta.triggers.map((tr) => [tr.toolkit.slug.toLowerCase(), tr.toolkit.name]))
  const slugs = [
    ...new Set([...meta.accounts.map((a) => a.toolkit.toLowerCase()), ...(row.toolkit ? [row.toolkit] : [])]),
  ]
  const appItems = slugs.map((slug) => ({ id: slug, label: toolkitNames.get(slug) ?? humanizeSlug(slug) }))
  const appTriggers = meta.triggers.filter((tr) => tr.toolkit.slug.toLowerCase() === row.toolkit)
  const matchingAccounts = meta.accounts.filter((a) => a.toolkit.toLowerCase() === row.toolkit)
  const selectedAccount = matchingAccounts.find((a) => a.id === row.accountId)
  const showAccountPicker = Boolean(row.toolkit) && (matchingAccounts.length > 1 || Boolean(row.accountId))
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
      <Blocks aria-hidden="true" />
      <Picker
        label={t('App')}
        value={row.toolkit}
        disabled={p.disabled || !appItems.length}
        items={appItems}
        change={(toolkit) => patch({ toolkit, trigger: '', accountId: '', config: {} })}
      >
        <span className="truncate">{appItems.find((a) => a.id === row.toolkit)?.label ?? t('App')}</span>
        <ChevronDown />
      </Picker>
      {showAccountPicker && (
        <Picker
          label={t('Account')}
          value={row.accountId || '__default__'}
          disabled={p.disabled}
          items={[
            { id: '__default__', label: t('Default', { ns: 'personal' }) },
            ...matchingAccounts.map((a) => ({ id: a.id, label: a.alias || a.email || a.id })),
            ...(row.accountId && !selectedAccount ? [{ id: row.accountId, label: row.accountId }] : []),
          ]}
          change={(id) => patch({ accountId: id === '__default__' ? '' : id })}
        >
          <span className="truncate">
            {selectedAccount
              ? selectedAccount.alias || selectedAccount.email || selectedAccount.id
              : row.accountId || t('Default', { ns: 'personal' })}
          </span>
          <ChevronDown />
        </Picker>
      )}
      {row.toolkit &&
        (appTriggers.length ? (
          <Picker
            label={t('Trigger')}
            value={row.trigger}
            disabled={p.disabled}
            items={appTriggers.map((tr) => ({
              id: tr.slug,
              label: tr.name || humanizeSlug(tr.slug, row.toolkit),
            }))}
            change={(trigger) => patch({ trigger, config: {} })}
          >
            <span className="truncate">
              {appTriggers.find((tr) => tr.slug === row.trigger)?.name ?? t('Trigger')}
            </span>
            <ChevronDown />
          </Picker>
        ) : (
          <span className="text-xs text-muted-foreground">{t('No triggers available')}</span>
        ))}
    </div>
  )
}

function ArrayConfigInput(p: {
  label: string
  value: unknown
  disabled?: boolean
  required?: boolean
  onChange: (next: string[]) => void
}) {
  const { t } = useTranslation('planning')
  const external = Array.isArray(p.value) ? p.value.join(', ') : typeof p.value === 'string' ? p.value : ''
  const [raw, setRaw] = useState(external)
  const [prevExternal, setPrevExternal] = useState(external)
  if (external !== prevExternal) {
    setPrevExternal(external)
    if (splitCsv(raw).join(', ') !== external) setRaw(external)
  }
  return (
    <Field label={p.label}>
      <Input
        value={raw}
        placeholder={t('Comma-separated')}
        disabled={p.disabled}
        required={p.required}
        onChange={(e) => {
          const next = e.currentTarget.value
          setRaw(next)
          p.onChange(splitCsv(next))
        }}
      />
    </Field>
  )
}

export function ComposioConfigFields(p: {
  row: TriggerEventDraft
  triggers: ComposioTriggerItem[]
  disabled?: boolean
  patch: PatchEvent
}) {
  const { t } = useTranslation('planning')
  const selected = p.triggers.find(
    (tr) => tr.toolkit.slug.toLowerCase() === p.row.toolkit && tr.slug === p.row.trigger,
  )
  const specs = selected ? extractTriggerConfigFields(selected.config) : []
  if (!specs.length) return null
  return (
    <div className="grid grid-cols-1 gap-2 border-t pt-2 md:grid-cols-2">
      {specs.map((spec) => {
        const val = p.row.config[spec.key]
        const setVal = (nextVal: unknown) => p.patch({ config: { ...p.row.config, [spec.key]: nextVal } })
        if (spec.kind === 'boolean')
          return (
            <Switch
              key={spec.key}
              label={spec.label}
              checked={Boolean(val)}
              disabled={p.disabled}
              onCheckedChange={setVal}
            />
          )
        if (spec.kind === 'enum' && spec.options)
          return (
            <PickerField
              key={spec.key}
              label={spec.label}
              value={typeof val === 'string' ? val : ''}
              placeholder={t('Select…')}
              disabled={p.disabled}
              items={spec.options.map((opt) => ({ id: opt, label: opt }))}
              change={setVal}
            />
          )
        if (spec.kind === 'array')
          return (
            <ArrayConfigInput
              key={spec.key}
              label={spec.label}
              value={val}
              disabled={p.disabled}
              required={spec.required}
              onChange={setVal}
            />
          )
        return (
          <Field key={spec.key} label={spec.label}>
            <Input
              type={spec.kind === 'number' ? 'number' : 'text'}
              value={val === undefined || val === null ? '' : String(val)}
              disabled={p.disabled}
              required={spec.required}
              onChange={(e) => {
                const raw = e.currentTarget.value
                const num = Number(raw)
                setVal(spec.kind === 'number' && raw.trim() !== '' && Number.isFinite(num) ? num : raw)
              }}
            />
          </Field>
        )
      })}
    </div>
  )
}
