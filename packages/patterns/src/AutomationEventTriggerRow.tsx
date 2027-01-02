import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Input, Picker } from '@mikka/ui'
import { ChevronDown, SlidersHorizontal, X } from 'lucide-react'
import { Notice } from './controls'
import { AgentBrandMark } from './ProviderMark'
import { Field, StatusPill } from './settings/shared'
import { localizeBuiltInEvent } from './AutomationsTable'
import { ComposioConfigFields, ComposioSentenceRow, type ComposioSourceMeta } from './AutomationEventComposio'
import {
  GITHUB_TRIGGER_EVENTS,
  LINEAR_TRIGGER_EVENTS,
  SLACK_TRIGGER_EVENTS,
  formatGithubRepository,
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
  composio: ComposioSourceMeta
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
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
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
  const targetKey = source === 'github' ? 'repositories' : source === 'linear' ? 'teams' : 'channels'
  const targetLabel =
    source === 'github' ? t('Repositories') : source === 'linear' ? t('Teams') : t('Channels')
  const addLabel =
    source === 'github' ? t('Add repo') : source === 'linear' ? t('Add team') : t('Add channel')
  const eventItems = events.map((id) => ({ id, label: localizeBuiltInEvent(id) }))
  return (
    <div className="flex min-w-0 flex-auto flex-wrap items-center gap-2">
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
      <div className="flex min-w-0 flex-wrap items-center gap-2">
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
            onChange={(next) => patch({ [targetKey]: next })}
          />
        )}
      </div>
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
    <div data-slot="trigger-filter-summary" className="flex min-w-0 flex-wrap items-center gap-1.5">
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
        <div className="ml-auto flex shrink-0 items-center gap-1">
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
