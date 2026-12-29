import { useTranslation } from 'react-i18next'
import { i18n } from '@mikka/i18n'
import { useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  api,
  type Environment,
  type EnvironmentSnapshotState,
  type EnvironmentSnapshotTemplateKind,
  type EnvironmentSnapshotView,
} from '@mikka/client'
import { Button, Modal, SegmentedControl, Textarea } from '@mikka/ui'
import { Camera, FileText, GitBranch, RefreshCw } from 'lucide-react'
import { Icon, Notice, useIntentKey } from './controls'
import { AgentBrandMark } from './ProviderMark'
import { formatShortTimestamp } from './schedule'

const pt = i18n.getFixedT(null, 'planning')

export const DEFAULT_INSTRUCTIONS_MAX_CHARS = 2000
export const SNAPSHOT_TEMPLATE_OPTIONS: { value: EnvironmentSnapshotTemplateKind; label: string }[] = [
  { value: 'claude', label: 'Claude' },
  { value: 'codex', label: 'Codex' },
]

export function formatRepositoryLabel(key: string) {
  const trimmed = key.trim()
  if (trimmed.startsWith('v2/')) {
    const parts = trimmed.split('/')
    if (parts.length >= 4 && parts[2] && parts[3]) return parts.slice(2).join('/')
  }
  return trimmed
}

export const countInstructionChars = (text: string) => [...text].length
export const isInstructionsDirty = (draft: string | null, server: string) =>
  draft !== null && draft !== server

export function canSaveInstructions(i: {
  canEdit: boolean
  archived: boolean
  isDirty: boolean
  charCount: number
  maxChars: number
  isPending: boolean
}) {
  return i.canEdit && !i.archived && i.isDirty && i.charCount <= i.maxChars && !i.isPending
}

const SNAPSHOT_META = {
  ready: { key: 'Ready', tone: 'success' },
  building: { key: 'Building', tone: 'working' },
  outdated: { key: 'Outdated', tone: 'attention' },
  failed: { key: 'Build failed', tone: 'destructive' },
} as const satisfies Record<EnvironmentSnapshotState, { key: string; tone: BadgeTone }>

export const snapshotStateLabel = (state?: EnvironmentSnapshotState | null, enabled?: boolean) =>
  enabled === false ? pt('Not enabled') : state ? pt(SNAPSHOT_META[state].key) : pt('Not built')

export const formatSnapshotTimestamp = (iso: string) => formatShortTimestamp(iso)

export type BadgeTone = 'muted' | 'success' | 'working' | 'attention' | 'destructive'

function PillText({ tone, label }: { tone: BadgeTone; label: string }) {
  if (tone === 'success') return <span className="text-status-success">{label}</span>
  if (tone === 'working') return <span className="text-status-working">{label}</span>
  if (tone === 'attention') return <span className="text-status-attention">{label}</span>
  if (tone === 'destructive') return <span className="text-destructive">{label}</span>
  return <span className="text-muted-foreground">{label}</span>
}

export function StatusPill({ tone, slot, label }: { tone: BadgeTone; slot?: string; label: string }) {
  return (
    <span
      data-slot={slot}
      className="shrink-0 rounded-md border bg-background px-2 py-0.5 text-xs font-medium"
    >
      <PillText tone={tone} label={label} />
    </span>
  )
}

type SectionProps = { scope: string; workspaceId: string; environmentId: string }

function SectionHeader({ icon, title, right }: { icon: ReactNode; title: string; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-foreground">
        {icon}
        <h3 className="truncate">{title}</h3>
      </div>
      {right && <div className="flex shrink-0 items-center gap-1.5">{right}</div>}
    </div>
  )
}

function SnapshotDetails({ snapshot }: { snapshot: EnvironmentSnapshotView }) {
  const log = snapshot.logTail.trim()
  const items = [
    [pt('Runtime template'), snapshot.templateKind === 'claude' ? 'Claude' : 'Codex', snapshot.templateKind],
    [pt('Snapshot version'), 'v' + snapshot.revision],
    [pt('Expires'), formatSnapshotTimestamp(snapshot.expiresAt)],
  ] as const
  return (
    <>
      <dl className="grid grid-cols-3 gap-2 text-xs">
        {items.map(([label, val, brand]) => (
          <div key={label} className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="inline-flex items-center gap-1.5 font-medium tabular-nums text-foreground">
              {brand && <AgentBrandMark brand={brand} />}
              {val}
            </dd>
          </div>
        ))}
      </dl>
      {log && (
        <div className="flex flex-col gap-1 border-t pt-2">
          {snapshot.state === 'failed' ? (
            <>
              <span className="text-xs font-medium text-destructive">{pt('Build error log')}</span>
              <pre className="max-h-28 overflow-auto rounded-md border bg-background p-2 font-mono text-xs whitespace-pre-wrap wrap-anywhere text-destructive">
                {log}
              </pre>
            </>
          ) : (
            <>
              <span className="text-xs text-muted-foreground">{pt('Recent logs')}</span>
              <pre className="max-h-24 overflow-auto rounded-md border bg-background p-2 font-mono text-xs whitespace-pre-wrap wrap-anywhere text-foreground">
                {log}
              </pre>
            </>
          )}
        </div>
      )}
    </>
  )
}

function EnvironmentSnapshotSection({ scope, workspaceId, environmentId }: SectionProps) {
  const client = useQueryClient()
  const intents = useIntentKey()
  const [kind, setKind] = useState<EnvironmentSnapshotTemplateKind>('claude')
  const [rebuilt, setRebuilt] = useState<number | null>(null)
  const queryKey = [scope, 'environmentSnapshot', environmentId, kind] as const
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => api.environmentSnapshot(workspaceId, environmentId, signal, kind),
  })
  const intent = 'env-snapshot:' + environmentId + ':' + kind
  const rebuild = useMutation({
    mutationFn: () => api.buildEnvironmentSnapshot(workspaceId, environmentId, intents.keyFor(intent), kind),
    onSuccess: async (result) => {
      intents.clear(intent)
      setRebuilt(result.revision)
      await client.invalidateQueries({ queryKey })
    },
  })
  const snapshot = query.data?.snapshot ?? null
  const enabled = query.data?.enabled
  const tone: BadgeTone = enabled === false || !snapshot ? 'muted' : SNAPSHOT_META[snapshot.state].tone
  const disabled = rebuild.isPending || query.isPending || enabled === false || snapshot?.state === 'building'
  const emptyText =
    enabled === false ? pt('Cloud snapshots disabled') : pt('No snapshot yet. Rebuild for faster startup.')
  const refetch = () => void query.refetch()
  return (
    <section data-slot="environment-snapshot" className="flex flex-col gap-3 rounded-xl border bg-card p-3.5">
      <SectionHeader
        icon={<Camera aria-hidden="true" />}
        title={pt('Cloud snapshot')}
        right={
          <>
            {query.isSuccess && (
              <StatusPill
                slot="environment-snapshot-status"
                tone={tone}
                label={snapshotStateLabel(snapshot?.state, enabled)}
              />
            )}
            <Icon label={pt('Refresh snapshot status')} action={refetch} disabled={query.isFetching}>
              <RefreshCw aria-hidden="true" />
            </Icon>
          </>
        }
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">{pt('Template')}</span>
        <SegmentedControl
          label={pt('Snapshot runtime template')}
          value={kind}
          onValueChange={(next) => {
            if (next !== 'claude' && next !== 'codex') return
            setKind(next)
            setRebuilt(null)
            rebuild.reset()
          }}
          options={SNAPSHOT_TEMPLATE_OPTIONS.map((o) => ({ ...o, icon: <AgentBrandMark brand={o.value} /> }))}
        />
      </div>
      <Notice error={query.error} retry={refetch} />
      {query.isPending && (
        <p role="status" className="text-xs text-muted-foreground">
          {pt('Loading snapshot status…')}
        </p>
      )}
      {query.isSuccess && !snapshot && <p className="text-xs text-muted-foreground">{emptyText}</p>}
      {query.isSuccess && snapshot && <SnapshotDetails snapshot={snapshot} />}
      <div className="flex flex-col gap-2 border-t pt-2.5">
        <Button
          variant="outline"
          disabled={disabled}
          onClick={() => {
            setRebuilt(null)
            rebuild.mutate()
          }}
        >
          <RefreshCw aria-hidden="true" />
          {rebuild.isPending ? pt('Rebuilding snapshot…') : pt('Rebuild snapshot')}
        </Button>
        {rebuilt !== null && (
          <p role="status" className="text-xs text-status-success">
            {pt('Snapshot rebuild requested (v{{version}})', { version: rebuilt })}
          </p>
        )}
        <Notice error={rebuild.error} retry={() => rebuild.mutate()} />
      </div>
    </section>
  )
}

function instructionsBadge(
  dirty: boolean,
  data?: { archived: boolean; canEdit: boolean; source: 'environment' | 'default' },
): { tone: BadgeTone; label: string } {
  if (dirty) return { tone: 'attention', label: pt('Unsaved') }
  if (data?.archived) return { tone: 'muted', label: i18n.t('Archived', { ns: 'shell' }) }
  if (!data?.canEdit) return { tone: 'muted', label: pt('Read-only') }
  return data.source === 'environment'
    ? { tone: 'success', label: pt('Configured') }
    : { tone: 'muted', label: pt('Empty by default') }
}

function InstructionsFooter(p: {
  charCount: number
  maxChars: number
  dirty: boolean
  saveAllowed: boolean
  isPending: boolean
  onReset: () => void
  onSave: () => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {p.charCount > p.maxChars ? (
        <span
          data-slot="environment-instructions-count"
          className="text-xs font-medium tabular-nums text-destructive"
        >
          {pt('{{count}} / {{max}} (limit exceeded)', { count: p.charCount, max: p.maxChars })}
        </span>
      ) : (
        <span
          data-slot="environment-instructions-count"
          className="text-xs tabular-nums text-muted-foreground"
        >
          {p.charCount} / {p.maxChars}
        </span>
      )}
      <div className="flex items-center gap-2">
        {p.dirty && !p.isPending && (
          <Button variant="ghost" onClick={p.onReset}>
            {pt('Discard')}
          </Button>
        )}
        <Button variant="primary" disabled={!p.saveAllowed} onClick={p.onSave}>
          {p.isPending ? pt('Saving instructions…') : pt('Save instructions')}
        </Button>
      </div>
    </div>
  )
}

function EnvironmentInstructionsSection({ scope, workspaceId, environmentId }: SectionProps) {
  const client = useQueryClient()
  const intents = useIntentKey()
  const [draft, setDraft] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const queryKey = [scope, 'environmentInstructions', environmentId] as const
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => api.environmentInstructions(workspaceId, environmentId, signal),
  })
  const data = query.data
  const serverValue = data?.instructions ?? ''
  const value = draft ?? serverValue
  const dirty = isInstructionsDirty(draft, serverValue)
  const maxChars = data?.maxChars ?? DEFAULT_INSTRUCTIONS_MAX_CHARS
  const charCount = countInstructionChars(value)
  const canEdit = Boolean(data?.canEdit) && !data?.archived
  const intent = 'env-instructions:' + environmentId + ':' + (data?.revision ?? 0)
  const save = useMutation({
    mutationFn: () =>
      api.saveEnvironmentInstructions(
        workspaceId,
        environmentId,
        value,
        intents.keyFor(intent),
        data?.revision,
      ),
    onSuccess: (updated) => {
      intents.clear(intent)
      client.setQueryData(queryKey, updated)
      setDraft(null)
      setSaved(true)
    },
  })
  const saveAllowed = canSaveInstructions({
    canEdit: Boolean(data?.canEdit),
    archived: Boolean(data?.archived),
    isDirty: dirty,
    charCount,
    maxChars,
    isPending: save.isPending,
  })
  const badge = instructionsBadge(dirty, data)
  const refetch = () => void query.refetch()
  return (
    <section
      data-slot="environment-instructions"
      className="flex flex-col gap-3 rounded-xl border bg-card p-3.5"
    >
      <SectionHeader
        icon={<FileText aria-hidden="true" />}
        title={pt('Environment instructions')}
        right={
          <>
            {data && <StatusPill tone={badge.tone} label={badge.label} />}
            <Icon label={pt('Refresh instructions')} action={refetch} disabled={query.isFetching}>
              <RefreshCw aria-hidden="true" />
            </Icon>
          </>
        }
      />
      <Notice error={query.error} retry={refetch} />
      {query.isPending && (
        <p role="status" className="text-xs text-muted-foreground">
          {pt('Loading instructions…')}
        </p>
      )}
      {data && (
        <>
          <p className="text-xs text-muted-foreground">
            {pt('Shared context injected when threads start here.')}
          </p>
          <Textarea
            aria-label={pt('Environment instructions')}
            aria-invalid={charCount > maxChars ? 'true' : 'false'}
            rows={5}
            value={value}
            readOnly={!canEdit || save.isPending}
            placeholder={
              canEdit ? pt('Enter shared environment instructions…') : pt('Instructions are read-only')
            }
            onChange={(event) => {
              const next = event.currentTarget.value
              setSaved(false)
              intents.clear(intent)
              if (save.isError) save.reset()
              setDraft(next === serverValue ? null : next)
            }}
          />
          <InstructionsFooter
            charCount={charCount}
            maxChars={maxChars}
            dirty={dirty}
            saveAllowed={saveAllowed}
            isPending={save.isPending}
            onReset={() => {
              setDraft(null)
              setSaved(false)
              intents.clear(intent)
              save.reset()
            }}
            onSave={() => {
              setSaved(false)
              save.mutate()
            }}
          />
          {saved && (
            <p role="status" className="text-xs text-status-success">
              {pt('Instructions saved')}
            </p>
          )}
          <Notice error={save.error} retry={saveAllowed ? () => save.mutate() : undefined} />
        </>
      )}
    </section>
  )
}

type DrawerProps = { environment: Environment; scope: string; workspaceId: string; close: () => void }

export function EnvironmentDetailDrawer({ environment, scope, workspaceId, close }: DrawerProps) {
  useTranslation('planning')
  const { id, name, repositoryKeys } = environment
  return (
    <Modal side="right" title={name} closeLabel={i18n.t('Close', { ns: 'shell' })} close={close}>
      <div data-slot="environment-detail" className="flex flex-col gap-5">
        <EnvironmentSnapshotSection
          key={'snap:' + id}
          scope={scope}
          workspaceId={workspaceId}
          environmentId={id}
        />
        <EnvironmentInstructionsSection
          key={'inst:' + id}
          scope={scope}
          workspaceId={workspaceId}
          environmentId={id}
        />
        <section
          data-slot="environment-repositories"
          className="flex flex-col gap-2.5 rounded-xl border bg-card p-3.5"
        >
          <SectionHeader
            icon={<GitBranch aria-hidden="true" />}
            title={pt('Linked repositories')}
            right={<StatusPill tone="muted" label={String(repositoryKeys.length)} />}
          />
          {repositoryKeys.length === 0 ? (
            <p className="text-xs text-muted-foreground">{pt('No linked repos')}</p>
          ) : (
            <ul className="flex flex-col divide-y rounded-lg border bg-background">
              {repositoryKeys.map((repoKey) => (
                <li
                  key={repoKey}
                  className="px-3 py-2 text-xs font-mono font-medium text-foreground wrap-anywhere"
                >
                  {formatRepositoryLabel(repoKey)}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Modal>
  )
}
