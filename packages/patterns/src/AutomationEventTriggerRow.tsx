import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ComposioAccount, ComposioTriggerItem } from '@mikka/client'
import { Button, Input, Picker, Switch } from '@mikka/ui'
import { Blocks, ChevronDown, SlidersHorizontal, X } from 'lucide-react'
import { Notice } from './controls'
import { AgentBrandMark } from './ProviderMark'
import { Field, PickerField, StatusPill } from './settings/shared'
import { localizeBuiltInEvent } from './AutomationsTable'
import {
  GITHUB_TRIGGER_EVENTS,
  LINEAR_TRIGGER_EVENTS,
  SLACK_TRIGGER_EVENTS,
  extractTriggerConfigFields,
  formatGithubRepository,
  humanizeSlug,
  splitCsv,
  supportsPullAuthors,
  type TriggerEventDraft,
} from './AutomationTriggerModel'

export type TriggerChoice = { id: string; label: string }
type SourceMeta = {
  options: TriggerChoice[]
  connected: boolean
  loading: boolean
  error: unknown
  retry: () => void
}
export type TriggerSourceMetadata = {
  github: SourceMeta
  linear: SourceMeta
  slack: SourceMeta
  composio: {
    accounts: ComposioAccount[]
    triggers: ComposioTriggerItem[]
    configured: boolean
    webhookConfigured: boolean
    loading: boolean
    error: unknown
    retry: () => void
  }
}

type PatchEvent = (diff: Partial<TriggerEventDraft>) => void

function InlineMultiPicker(p: {
  label: string
  addLabel: string
  options: TriggerChoice[]
  selected: string[]
  disabled?: boolean
  formatMissing?: (id: string) => string
  onChange: (next: string[]) => void
}) {
  const { t } = useTranslation('planning')
  const labels = new Map(p.options.map((o) => [o.id, o.label]))
  const remaining = p.options.filter((o) => !p.selected.includes(o.id))
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {p.selected.map((id) => {
        const text = labels.get(id) ?? (p.formatMissing ? p.formatMissing(id) : id)
        return (
          <Button
            key={id}
            variant="outline"
            disabled={p.disabled}
            aria-label={t('Remove {{name}}', { name: text })}
            onClick={() => p.onChange(p.selected.filter((x) => x !== id))}
          >
            <span className="truncate">{text}</span>
            <X aria-hidden="true" />
          </Button>
        )
      })}
      {remaining.length > 0 && (
        <Picker
          label={p.label}
          value=""
          disabled={p.disabled}
          items={remaining}
          change={(id) => p.onChange([...p.selected, id])}
        >
          <span className="truncate">{p.selected.length ? '+ ' + p.addLabel : t('Select…')}</span>
          <ChevronDown />
        </Picker>
      )}
    </div>
  )
}

function BuiltInSentenceRow(p: {
  source: 'github' | 'linear' | 'slack'
  row: TriggerEventDraft
  meta: SourceMeta
  disabled?: boolean
  patch: PatchEvent
}) {
  const { t } = useTranslation('planning')
  const { source, row, meta, patch } = p
  const events =
    source === 'github'
      ? GITHUB_TRIGGER_EVENTS
      : source === 'linear'
        ? LINEAR_TRIGGER_EVENTS
        : SLACK_TRIGGER_EVENTS
  const selected = source === 'github' ? row.repositories : source === 'linear' ? row.teams : row.channels
  const targetLabel =
    source === 'github' ? t('Repositories') : source === 'linear' ? t('Teams') : t('Channels')
  const addLabel =
    source === 'github' ? t('Add repo') : source === 'linear' ? t('Add team') : t('Add channel')
  const eventItems = events.map((id) => ({ id, label: localizeBuiltInEvent(id) }))
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
      <AgentBrandMark brand={source} />
      <Picker
        label={t('Event')}
        value={row.event}
        disabled={p.disabled}
        items={eventItems}
        change={(event) => patch({ event })}
      >
        <span className="truncate">{localizeBuiltInEvent(row.event)}</span>
        <ChevronDown />
      </Picker>
      <span className="text-xs text-muted-foreground">{t('in')}</span>
      {meta.error ? (
        <Notice error={meta.error} retry={meta.retry} />
      ) : meta.loading && !meta.options.length ? (
        <span role="status" className="text-xs text-muted-foreground">
          {t('Loading…')}
        </span>
      ) : !meta.connected && !meta.options.length && !selected.length ? (
        <span className="text-xs text-muted-foreground">{t('Connect in Settings')}</span>
      ) : (
        <InlineMultiPicker
          label={targetLabel}
          addLabel={addLabel}
          options={meta.options}
          selected={selected}
          disabled={p.disabled}
          formatMissing={source === 'github' ? formatGithubRepository : undefined}
          onChange={(next) =>
            patch(
              source === 'github'
                ? { repositories: next }
                : source === 'linear'
                  ? { teams: next }
                  : { channels: next },
            )
          }
        />
      )}
    </div>
  )
}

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

function ComposioSentenceRow(p: {
  row: TriggerEventDraft
  meta: TriggerSourceMetadata['composio']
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

function ComposioConfigFields(p: {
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
              onCheckedChange={(checked) => setVal(checked)}
            />
          )
        if (spec.kind === 'enum' && spec.options)
          return (
            <PickerField
              key={spec.key}
              label={spec.label}
              value={typeof val === 'string' ? val : ''}
              disabled={p.disabled}
              items={spec.options.map((opt) => ({ id: opt, label: opt }))}
              change={(next) => setVal(next)}
            />
          )
        if (spec.kind === 'array')
          return (
            <Field key={spec.key} label={spec.label}>
              <Input
                value={Array.isArray(val) ? val.join(', ') : typeof val === 'string' ? val : ''}
                placeholder={t('Comma-separated')}
                disabled={p.disabled}
                required={spec.required}
                onChange={(e) => setVal(splitCsv(e.currentTarget.value))}
              />
            </Field>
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

function ActiveFilterPills({ row }: { row: TriggerEventDraft }) {
  const { t } = useTranslation('planning')
  const pills: string[] = []
  if (row.source === 'github' && row.branches.trim()) pills.push(t('Branches') + ': ' + row.branches.trim())
  if ((row.source === 'github' || row.source === 'linear') && row.labels.trim())
    pills.push(t('Labels') + ': ' + row.labels.trim())
  if (row.source === 'github' && supportsPullAuthors(row.event) && row.pullAuthors.trim())
    pills.push(t('PR authors') + ': ' + row.pullAuthors.trim())
  if (row.source === 'slack' && row.event === 'reaction_added' && row.reactions.trim())
    pills.push(t('Reactions') + ': ' + row.reactions.trim())
  if (row.runWhen.trim()) pills.push(t('Run condition') + ': ' + row.runWhen.trim())
  if (!pills.length) return null
  return (
    <div data-slot="trigger-filter-summary" className="flex flex-wrap items-center gap-1.5">
      {pills.map((label) => (
        <StatusPill key={label} tone="neutral">
          {label}
        </StatusPill>
      ))}
    </div>
  )
}

export function AutomationEventTriggerRow(p: {
  row: TriggerEventDraft
  meta: TriggerSourceMetadata
  disabled?: boolean
  onUpdate: (next: TriggerEventDraft) => void
  onRemove: () => void
}) {
  const { t } = useTranslation('planning')
  const { row, meta } = p
  const [showFilters, setShowFilters] = useState(false)
  const patch: PatchEvent = (diff) => p.onUpdate({ ...row, ...diff })
  const scopedFields: { key: 'branches' | 'labels' | 'pullAuthors' | 'reactions'; label: string }[] =
    row.source === 'github'
      ? [
          { key: 'branches', label: t('Branches') },
          { key: 'labels', label: t('Labels') },
          ...(supportsPullAuthors(row.event)
            ? [{ key: 'pullAuthors' as const, label: t('PR authors') }]
            : []),
        ]
      : row.source === 'linear'
        ? [{ key: 'labels', label: t('Labels') }]
        : row.source === 'slack' && row.event === 'reaction_added'
          ? [{ key: 'reactions', label: t('Reactions') }]
          : []
  return (
    <div
      data-slot="automation-event-row"
      className="flex flex-col gap-2.5 rounded-xl border bg-card px-4 py-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        {row.source === 'composio' ? (
          <ComposioSentenceRow row={row} meta={meta.composio} disabled={p.disabled} patch={patch} />
        ) : (
          <BuiltInSentenceRow
            source={row.source}
            row={row}
            meta={meta[row.source]}
            disabled={p.disabled}
            patch={patch}
          />
        )}
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            aria-pressed={showFilters}
            disabled={p.disabled}
            onClick={() => setShowFilters((v) => !v)}
          >
            <SlidersHorizontal aria-hidden="true" />
            {t('Filter')}
          </Button>
          <Button variant="icon" aria-label={t('Remove trigger')} disabled={p.disabled} onClick={p.onRemove}>
            <X aria-hidden="true" />
          </Button>
        </div>
      </div>

      {!showFilters && <ActiveFilterPills row={row} />}

      {row.source === 'composio' && (
        <ComposioConfigFields
          row={row}
          triggers={meta.composio.triggers}
          disabled={p.disabled}
          patch={patch}
        />
      )}

      {showFilters && (
        <div className="flex flex-col gap-2 border-t pt-2">
          {scopedFields.length > 0 && (
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {scopedFields.map((field) => (
                <Field key={field.key} label={field.label}>
                  <Input
                    value={row[field.key]}
                    placeholder={t('Comma-separated')}
                    disabled={p.disabled}
                    onChange={(e) => patch({ [field.key]: e.currentTarget.value })}
                  />
                </Field>
              ))}
            </div>
          )}
          <Field label={t('Run condition')}>
            <Input
              value={row.runWhen}
              placeholder={t('Optional condition')}
              maxLength={500}
              disabled={p.disabled}
              onChange={(e) => patch({ runWhen: e.currentTarget.value })}
            />
          </Field>
        </div>
      )}
    </div>
  )
}
