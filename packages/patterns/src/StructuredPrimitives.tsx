import { useTranslation } from 'react-i18next'
import { Check, CircleAlert, LoaderCircle } from 'lucide-react'
import type {
  SemanticCardTone,
  UiSpecChecklistNode,
  UiSpecCompareNode,
  UiSpecDiffNode,
  UiSpecMetricNode,
  UiSpecNode,
  UiSpecSectionNode,
  UiSpecStackNode,
  UiSpecTableNode,
  UiSpecTabsNode,
} from '@mikka/client'
import { Button, Disclosure, SectionTabs } from '@mikka/ui'
import { DiffFileContent } from './DiffViewer'
import { parseUnifiedDiff } from './diffParsing'
import { SemanticPill } from './PlanningBadges'
import { ProgressRing, type ProgressRingTone } from './ProgressRing'
import { TableViewport } from './TableViewport'

export type CardInteractionState = {
  openSections: Record<string, boolean>
  activeTabs: Record<string, string>
  checkedItems: Record<string, boolean>
}

export type CardInteractionActions = {
  setSectionOpen: (nodeId: string, open: boolean) => void
  setActiveTab: (nodeId: string, tabId: string) => void
  setItemChecked: (itemKey: string, checked: boolean) => void
}

export function createInitialCardInteractionState(): CardInteractionState {
  return { openSections: {}, activeTabs: {}, checkedItems: {} }
}

function toRingTone(tone?: SemanticCardTone): ProgressRingTone {
  if (tone === 'destructive') return 'blocked'
  if (tone === 'working' || tone === 'attention' || tone === 'success') return tone
  return 'muted'
}

function StackView({
  node,
  state,
  actions,
}: {
  node: UiSpecStackNode
  state: CardInteractionState
  actions: CardInteractionActions
}) {
  const body = node.children.map((child) => (
    <UiSpecNodeView key={child.id} node={child} state={state} actions={actions} />
  ))
  if (node.direction === 'horizontal') {
    if (node.gap === 'sm') {
      return (
        <div data-slot="genui-stack" className="flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap">
          {body}
        </div>
      )
    }
    return (
      <div data-slot="genui-stack" className="flex min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap">
        {body}
      </div>
    )
  }
  if (node.gap === 'sm') {
    return (
      <div data-slot="genui-stack" className="flex min-w-0 flex-col gap-2">
        {body}
      </div>
    )
  }
  return (
    <div data-slot="genui-stack" className="flex min-w-0 flex-col gap-3">
      {body}
    </div>
  )
}

function SectionView({
  node,
  state,
  actions,
}: {
  node: UiSpecSectionNode
  state: CardInteractionState
  actions: CardInteractionActions
}) {
  const content = (
    <div className="flex min-w-0 flex-col gap-2 pt-1.5">
      {node.children.map((child) => (
        <UiSpecNodeView key={child.id} node={child} state={state} actions={actions} />
      ))}
    </div>
  )
  if (node.collapsible) {
    const open = state.openSections[node.id] ?? node.defaultOpen ?? true
    return (
      <section data-slot="genui-section" className="rounded-lg border bg-background p-2">
        <Disclosure
          open={open}
          onOpenChange={(next) => actions.setSectionOpen(node.id, next)}
          trigger={<span className="truncate font-medium text-foreground">{node.title}</span>}
        >
          {content}
        </Disclosure>
      </section>
    )
  }
  return (
    <section
      data-slot="genui-section"
      className="flex min-w-0 flex-col gap-2 rounded-lg border bg-background p-3"
    >
      <h4 className="text-xs font-medium text-foreground wrap-anywhere">{node.title}</h4>
      {content}
    </section>
  )
}

function MetricView({ node }: { node: UiSpecMetricNode }) {
  return (
    <div
      data-slot="genui-metric"
      className="flex min-w-0 flex-1 flex-col gap-1.5 rounded-lg border bg-background p-3"
    >
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="truncate text-xs text-muted-foreground">{node.label}</span>
        {node.delta && <SemanticPill label={node.delta} tone={node.tone ?? 'neutral'} />}
      </div>
      <div className="flex items-center justify-between gap-2">
        <div className="text-base font-semibold tabular-nums text-foreground wrap-anywhere">{node.value}</div>
        {node.progress !== undefined && (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs tabular-nums text-muted-foreground">
            <ProgressRing value={node.progress / 100} tone={toRingTone(node.tone)} />
            <span>{Math.round(node.progress)}%</span>
          </span>
        )}
      </div>
    </div>
  )
}

function CompareView({ node }: { node: UiSpecCompareNode }) {
  return (
    <div data-slot="genui-compare" className="grid min-w-0 grid-cols-1 gap-2.5 sm:grid-cols-2">
      {node.items.map((item) => (
        <article
          key={item.id}
          data-slot="genui-compare-item"
          className="flex min-w-0 flex-col gap-2 rounded-lg border bg-background p-3"
        >
          <div className="flex min-w-0 items-center justify-between gap-2">
            <h4 className="min-w-0 truncate text-xs font-semibold text-foreground">{item.title}</h4>
            {item.badge && <SemanticPill label={item.badge} tone={item.tone ?? 'neutral'} />}
          </div>
          <dl className="flex min-w-0 flex-col gap-1 text-xs">
            {item.points.map((point, idx) => (
              <div
                key={point.label + ':' + idx}
                className="flex min-w-0 items-baseline justify-between gap-2"
              >
                <dt className="shrink-0 text-muted-foreground">{point.label}</dt>
                <dd className="min-w-0 truncate text-right font-medium tabular-nums text-foreground">
                  {point.value}
                </dd>
              </div>
            ))}
          </dl>
        </article>
      ))}
    </div>
  )
}

function TableView({ node }: { node: UiSpecTableNode }) {
  return (
    <div data-slot="genui-table" className="flex min-w-0 flex-col gap-1.5">
      <h4 className="text-xs font-medium text-foreground wrap-anywhere">{node.title}</h4>
      <TableViewport title={node.title}>
        <table className="min-w-full shrink-0 border-collapse text-left text-xs">
          <thead className="border-b bg-muted/50 font-medium text-muted-foreground">
            <tr>
              {node.columns.map((col, idx) => (
                <th key={col + ':' + idx} scope="col" className="whitespace-nowrap px-2.5 py-1.5">
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {node.rows.map((row, rowIdx) => (
              <tr key={rowIdx}>
                {node.columns.map((_, colIdx) => (
                  <td key={colIdx} className="whitespace-nowrap px-2.5 py-1.5 tabular-nums text-foreground">
                    {row[colIdx] ?? ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </TableViewport>
    </div>
  )
}

function ChecklistStatusIcon({ status }: { status: 'pending' | 'in_progress' | 'done' | 'blocked' }) {
  if (status === 'done') {
    return (
      <span aria-hidden="true" className="inline-flex shrink-0 items-center text-status-success">
        <Check />
      </span>
    )
  }
  if (status === 'in_progress') {
    return (
      <span aria-hidden="true" className="inline-flex shrink-0 items-center text-status-working">
        <LoaderCircle />
      </span>
    )
  }
  if (status === 'blocked') {
    return (
      <span aria-hidden="true" className="inline-flex shrink-0 items-center text-destructive">
        <CircleAlert />
      </span>
    )
  }
  return (
    <span
      aria-hidden="true"
      className="inline-block size-3 shrink-0 rounded-full border border-muted-foreground/60"
    />
  )
}

function ChecklistView({
  node,
  state,
  actions,
}: {
  node: UiSpecChecklistNode
  state: CardInteractionState
  actions: CardInteractionActions
}) {
  const { t } = useTranslation('threads')
  const statusLabel = (status: UiSpecChecklistNode['items'][number]['status']) =>
    status === 'done'
      ? t('Done')
      : status === 'in_progress'
        ? t('In progress', { ns: 'factory' })
        : status === 'blocked'
          ? t('Blocked', { ns: 'factory' })
          : t('Pending', { ns: 'factory' })
  return (
    <ul data-slot="genui-checklist" className="flex min-w-0 flex-col gap-1.5">
      {node.items.map((item) => {
        const key = node.id + ':' + item.id
        const checked = state.checkedItems[key] ?? item.status === 'done'
        const effectiveStatus = item.checkable ? (checked ? 'done' : 'pending') : item.status
        return (
          <li
            key={item.id}
            data-slot="genui-checklist-item"
            data-checked={checked ? 'true' : 'false'}
            className="min-w-0 rounded-lg border bg-background px-2 py-1"
          >
            {item.checkable ? (
              <Button
                variant="row"
                aria-pressed={checked}
                onClick={() => actions.setItemChecked(key, !checked)}
              >
                <ChecklistStatusIcon status={effectiveStatus} />
                <span className="min-w-0 flex-1 text-left text-xs text-foreground wrap-anywhere">
                  {item.label}
                </span>
                {item.detail && <span className="shrink-0 text-xs text-muted-foreground">{item.detail}</span>}
              </Button>
            ) : (
              <div className="flex min-w-0 items-center gap-2 py-1 text-xs">
                <ChecklistStatusIcon status={effectiveStatus} />
                <span className="sr-only">{statusLabel(effectiveStatus)}</span>
                <span className="min-w-0 flex-1 text-foreground wrap-anywhere">{item.label}</span>
                {item.detail && <span className="shrink-0 text-muted-foreground">{item.detail}</span>}
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function DiffNodeView({ node }: { node: UiSpecDiffNode }) {
  const [parsed] = parseUnifiedDiff(node.patch, node.path)
  if (!parsed) return null
  const mappedStatus = node.status === 'untracked' ? 'added' : node.status
  const file = mappedStatus ? { ...parsed, status: mappedStatus } : parsed
  return (
    <div
      data-slot="genui-diff"
      className="flex min-w-0 flex-col overflow-hidden rounded-lg border bg-background text-xs"
    >
      <div className="flex items-center justify-between gap-2 bg-muted/40 px-3 py-1.5">
        <span className="min-w-0 truncate font-mono font-medium text-foreground" title={file.path}>
          {file.path}
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 tabular-nums">
          {!!file.additions && <span className="text-diff-add-fg">+{file.additions}</span>}
          {!!file.deletions && <span className="text-diff-remove-fg">-{file.deletions}</span>}
        </span>
      </div>
      <DiffFileContent file={file} layout="unified" />
    </div>
  )
}

function TabsNodeView({
  node,
  state,
  actions,
}: {
  node: UiSpecTabsNode
  state: CardInteractionState
  actions: CardInteractionActions
}) {
  const stored = state.activeTabs[node.id]
  const fallback =
    (node.defaultTab && node.items.some((item) => item.id === node.defaultTab) && node.defaultTab) ||
    node.items[0]?.id ||
    ''
  const active = stored && node.items.some((item) => item.id === stored) ? stored : fallback
  const label = node.items.map((item) => item.label).join(' / ')

  return (
    <div data-slot="genui-tabs" className="min-w-0">
      <SectionTabs
        variant="pill"
        label={label}
        value={active}
        onValueChange={(next) => actions.setActiveTab(node.id, next)}
        items={node.items.map((item) => ({
          value: item.id,
          label: item.label,
          badge: item.badge,
          content: (
            <div className="flex min-w-0 flex-col gap-2">
              {item.children.map((child) => (
                <UiSpecNodeView key={child.id} node={child} state={state} actions={actions} />
              ))}
            </div>
          ),
        }))}
      />
    </div>
  )
}

export function UiSpecNodeView({
  node,
  state,
  actions,
}: {
  node: UiSpecNode
  state: CardInteractionState
  actions: CardInteractionActions
}) {
  switch (node.type) {
    case 'stack':
      return <StackView node={node} state={state} actions={actions} />
    case 'section':
      return <SectionView node={node} state={state} actions={actions} />
    case 'metric':
      return <MetricView node={node} />
    case 'compare':
      return <CompareView node={node} />
    case 'table':
      return <TableView node={node} />
    case 'checklist':
      return <ChecklistView node={node} state={state} actions={actions} />
    case 'diff':
      return <DiffNodeView node={node} />
    case 'tabs':
      return <TabsNodeView node={node} state={state} actions={actions} />
  }
}
