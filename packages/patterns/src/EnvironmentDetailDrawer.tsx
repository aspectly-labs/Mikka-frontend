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

const SNAPSHOT_META: Record<EnvironmentSnapshotState, { label: string; tone: BadgeTone }> = {
  ready: { label: '就绪', tone: 'success' },
  building: { label: '构建中', tone: 'working' },
  outdated: { label: '已过期', tone: 'attention' },
  failed: { label: '构建失败', tone: 'destructive' },
}

export const snapshotStateLabel = (state?: EnvironmentSnapshotState | null, enabled?: boolean) =>
  enabled === false ? '未启用' : state ? SNAPSHOT_META[state].label : '未生成'

export const formatSnapshotTimestamp = (iso: string) =>
  new Date(iso).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })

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
    ['运行模板', snapshot.templateKind === 'claude' ? 'Claude' : 'Codex'],
    ['快照版本', 'v' + snapshot.revision],
    ['有效期至', formatSnapshotTimestamp(snapshot.expiresAt)],
  ] as const
  return (
    <>
      <dl className="grid grid-cols-3 gap-2 text-xs">
        {items.map(([label, val]) => (
          <div key={label} className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-medium tabular-nums text-foreground">{val}</dd>
          </div>
        ))}
      </dl>
      {log && (
        <div className="flex flex-col gap-1 border-t pt-2">
          {snapshot.state === 'failed' ? (
            <>
              <span className="text-xs font-medium text-destructive">构建错误日志</span>
              <pre className="max-h-28 overflow-auto rounded-md border bg-background p-2 font-mono text-xs whitespace-pre-wrap wrap-anywhere text-destructive">
                {log}
              </pre>
            </>
          ) : (
            <>
              <span className="text-xs text-muted-foreground">最近日志</span>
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
  const [templateKind, setTemplateKind] = useState<EnvironmentSnapshotTemplateKind>('claude')
  const [notice, setNotice] = useState<string | null>(null)
  const queryKey = [scope, 'environmentSnapshot', environmentId, templateKind] as const
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => api.environmentSnapshot(workspaceId, environmentId, signal, templateKind),
  })
  const intent = 'env-snapshot:' + environmentId + ':' + templateKind
  const rebuild = useMutation({
    mutationFn: () =>
      api.buildEnvironmentSnapshot(workspaceId, environmentId, intents.keyFor(intent), templateKind),
    onSuccess: async (result) => {
      intents.clear(intent)
      setNotice('已提交快照重建请求（v' + result.revision + '）')
      await client.invalidateQueries({ queryKey })
    },
  })
  const snapshot = query.data?.snapshot ?? null
  const enabled = query.data?.enabled
  const tone: BadgeTone = enabled === false || !snapshot ? 'muted' : SNAPSHOT_META[snapshot.state].tone
  const disabled = rebuild.isPending || query.isPending || enabled === false || snapshot?.state === 'building'
  const emptyText =
    enabled === false ? '当前环境未启用云端快照预热' : '尚未生成云端快照，可手动重建以加速沙箱启动。'
  return (
    <section data-slot="environment-snapshot" className="flex flex-col gap-3 rounded-xl border bg-card p-3.5">
      <SectionHeader
        icon={<Camera aria-hidden="true" />}
        title="云端快照"
        right={
          <>
            {query.isSuccess && (
              <StatusPill
                slot="environment-snapshot-status"
                tone={tone}
                label={snapshotStateLabel(snapshot?.state, enabled)}
              />
            )}
            <Icon label="刷新快照状态" action={() => void query.refetch()} disabled={query.isFetching}>
              <RefreshCw aria-hidden="true" />
            </Icon>
          </>
        }
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">模板</span>
        <SegmentedControl
          label="快照运行模板"
          value={templateKind}
          onValueChange={(next) => {
            if (next !== 'claude' && next !== 'codex') return
            setTemplateKind(next)
            setNotice(null)
            rebuild.reset()
          }}
          options={SNAPSHOT_TEMPLATE_OPTIONS}
        />
      </div>
      <Notice error={query.error} retry={() => void query.refetch()} />
      {query.isPending && (
        <p role="status" className="text-xs text-muted-foreground">
          正在读取快照状态…
        </p>
      )}
      {query.isSuccess && !snapshot && <p className="text-xs text-muted-foreground">{emptyText}</p>}
      {query.isSuccess && snapshot && <SnapshotDetails snapshot={snapshot} />}
      <div className="flex flex-col gap-2 border-t pt-2.5">
        <Button
          variant="outline"
          disabled={disabled}
          onClick={() => {
            setNotice(null)
            rebuild.mutate()
          }}
        >
          <RefreshCw aria-hidden="true" />
          {rebuild.isPending ? '正在重建快照…' : '重建快照'}
        </Button>
        {notice && (
          <p role="status" className="text-xs text-status-success">
            {notice}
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
  if (dirty) return { tone: 'attention', label: '未保存' }
  if (data?.archived) return { tone: 'muted', label: '已归档' }
  if (!data?.canEdit) return { tone: 'muted', label: '只读' }
  return data.source === 'environment'
    ? { tone: 'success', label: '已配置' }
    : { tone: 'muted', label: '默认为空' }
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
          {p.charCount} / {p.maxChars}（超出上限）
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
            放弃更改
          </Button>
        )}
        <Button variant="primary" disabled={!p.saveAllowed} onClick={p.onSave}>
          {p.isPending ? '正在保存…' : '保存指令'}
        </Button>
      </div>
    </div>
  )
}

function EnvironmentInstructionsSection({ scope, workspaceId, environmentId }: SectionProps) {
  const client = useQueryClient()
  const intents = useIntentKey()
  const [draft, setDraft] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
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
      setNotice('已保存环境指令')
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
  return (
    <section
      data-slot="environment-instructions"
      className="flex flex-col gap-3 rounded-xl border bg-card p-3.5"
    >
      <SectionHeader
        icon={<FileText aria-hidden="true" />}
        title="环境指令"
        right={
          <>
            {data && <StatusPill tone={badge.tone} label={badge.label} />}
            <Icon label="刷新环境指令" action={() => void query.refetch()} disabled={query.isFetching}>
              <RefreshCw aria-hidden="true" />
            </Icon>
          </>
        }
      />
      <Notice error={query.error} retry={() => void query.refetch()} />
      {query.isPending && (
        <p role="status" className="text-xs text-muted-foreground">
          正在读取环境指令…
        </p>
      )}
      {data && (
        <>
          <p className="text-xs text-muted-foreground">每次在该环境启动线程时自动注入的共享上下文与约束。</p>
          <Textarea
            aria-label="环境指令"
            aria-invalid={charCount > maxChars ? 'true' : 'false'}
            rows={5}
            value={value}
            readOnly={!canEdit || save.isPending}
            placeholder={
              canEdit ? '输入此环境的共享指令（如构建命令、代码规范、运行约束）…' : '当前环境指令为只读'
            }
            onChange={(event) => {
              const next = event.currentTarget.value
              setNotice(null)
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
              setNotice(null)
              intents.clear(intent)
              save.reset()
            }}
            onSave={() => {
              setNotice(null)
              save.mutate()
            }}
          />
          {notice && (
            <p role="status" className="text-xs text-status-success">
              {notice}
            </p>
          )}
          <Notice error={save.error} retry={saveAllowed ? () => save.mutate() : undefined} />
        </>
      )}
    </section>
  )
}

export function EnvironmentDetailDrawer({
  environment,
  scope,
  workspaceId,
  close,
}: {
  environment: Environment
  scope: string
  workspaceId: string
  close: () => void
}) {
  const { id, name, repositoryKeys } = environment
  return (
    <Modal side="right" title={name} close={close}>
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
            title="关联仓库"
            right={<StatusPill tone="muted" label={String(repositoryKeys.length)} />}
          />
          {repositoryKeys.length === 0 ? (
            <p className="text-xs text-muted-foreground">此环境尚未绑定代码仓库</p>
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
