import { Fragment, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@mikka/ui'
import { Plus } from 'lucide-react'
import { toSplitDiffRows, type DiffHunk, type DiffLine } from './diffParsing'

export type LineReviewContext = {
  line: DiffLine
  hunk: DiffHunk
  lineIndex: number
}

export type LineReview = (
  line: number,
  side: 'old' | 'new',
  label: string,
  context?: LineReviewContext,
) => { trigger: ReactNode; inline: ReactNode }

export type ExpandUnchangedHandler = (hunkIndex: number, edge: 'before' | 'after') => void

type HunkProps = {
  hunk: DiffHunk
  hunkIndex: number
  review?: LineReview
  onExpandUnchanged?: ExpandUnchangedHandler
  expandingGapKey?: string | null
}

function DiffUnchangedDivider({
  count,
  onExpand,
  expanding,
}: {
  count: number
  onExpand?: () => void
  expanding?: boolean
}) {
  const { t } = useTranslation(['inspector', 'common'])
  const expandLabel = expanding
    ? t('Loading…', { ns: 'common' })
    : t('Expand {{count, number}} unchanged lines', { count })
  return (
    <div
      data-slot="diff-unchanged-divider"
      data-unchanged-count={count}
      className="flex items-center justify-center border-y bg-sidebar px-3 py-1 text-xs tabular-nums text-muted-foreground"
    >
      {onExpand ? (
        <Button variant="ghost" disabled={expanding} aria-label={expandLabel} onClick={onExpand}>
          <Plus aria-hidden="true" />
          <span>{expandLabel}</span>
        </Button>
      ) : (
        <span>{t('{{count, number}} unchanged lines', { count })}</span>
      )}
    </div>
  )
}

function UnifiedDiffLine({ line, action }: { line: DiffLine; action?: ReactNode }) {
  const body = (
    <>
      {action}
      <span aria-hidden="true" className="w-3 shrink-0 select-none text-center">
        {line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : line.kind === 'meta' ? '' : ' '}
      </span>
      <code className="whitespace-pre">{line.text}</code>
    </>
  )
  if (line.kind === 'add')
    return (
      <div
        data-diff-line="add"
        className="flex min-w-full w-max items-start gap-2 bg-diff-add-bg px-3 py-0.5 text-diff-add-fg"
      >
        {body}
      </div>
    )
  if (line.kind === 'remove')
    return (
      <div
        data-diff-line="remove"
        className="flex min-w-full w-max items-start gap-2 bg-diff-remove-bg px-3 py-0.5 text-diff-remove-fg"
      >
        {body}
      </div>
    )
  return (
    <div
      data-diff-line={line.kind}
      className="flex min-w-full w-max items-start gap-2 bg-background px-3 py-0.5 text-muted-foreground"
    >
      {body}
    </div>
  )
}

export function UnifiedHunk({ hunk, hunkIndex, review, onExpandUnchanged, expandingGapKey }: HunkProps) {
  const { t } = useTranslation('inspector')
  const beforeKey = hunkIndex + ':before'
  const afterKey = hunkIndex + ':after'
  return (
    <div data-slot="diff-hunk" data-diff-hunk="unified" className="flex flex-col border-t">
      {Boolean(hunk.unchangedBefore && hunk.unchangedBefore > 0) && (
        <DiffUnchangedDivider
          count={hunk.unchangedBefore!}
          onExpand={onExpandUnchanged ? () => onExpandUnchanged(hunkIndex, 'before') : undefined}
          expanding={expandingGapKey === beforeKey}
        />
      )}
      {hunk.header && (
        <div className="border-b bg-sidebar px-3 py-1 text-xs text-muted-foreground">
          <code className="block truncate">{hunk.header}</code>
        </div>
      )}
      {hunk.lines.length > 0 && (
        <div
          tabIndex={0}
          role="region"
          aria-label={t('Diff hunk')}
          className="flex flex-col overflow-x-auto py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          {hunk.lines.map((line, index) => {
            const label =
              line.oldLine && line.newLine
                ? line.oldLine + ':' + line.newLine
                : String(line.oldLine ?? line.newLine ?? '')
            const num = line.newLine ?? line.oldLine
            const action = num
              ? review?.(num, line.newLine ? 'new' : 'old', label, { line, hunk, lineIndex: index })
              : null
            return (
              <Fragment key={line.kind + ':' + label + ':' + index}>
                <UnifiedDiffLine
                  line={line}
                  action={
                    action?.trigger ?? (
                      <span className="min-w-14 shrink-0 select-none text-right tabular-nums">{label}</span>
                    )
                  }
                />
                {action?.inline}
              </Fragment>
            )
          })}
        </div>
      )}
      {Boolean(hunk.unchangedAfter && hunk.unchangedAfter > 0) && (
        <DiffUnchangedDivider
          count={hunk.unchangedAfter!}
          onExpand={onExpandUnchanged ? () => onExpandUnchanged(hunkIndex, 'after') : undefined}
          expanding={expandingGapKey === afterKey}
        />
      )}
    </div>
  )
}

function SplitCell({
  line,
  side,
  action,
}: {
  line: DiffLine | null
  side: 'before' | 'after'
  action?: ReactNode
}) {
  if (!line)
    return (
      <div
        data-diff-side={side}
        data-diff-line="empty"
        className="min-w-0 bg-sidebar px-2 py-0.5 text-muted-foreground"
      >
        <span aria-hidden="true"> </span>
      </div>
    )
  const num = side === 'before' ? line.oldLine : line.newLine
  const body = (
    <>
      {action ?? <span className="min-w-11 shrink-0 select-none text-right tabular-nums">{num ?? ''}</span>}
      <span aria-hidden="true" className="w-3 shrink-0 select-none text-center">
        {line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : line.kind === 'meta' ? '' : ' '}
      </span>
      <code className="whitespace-pre">{line.text}</code>
    </>
  )
  if (line.kind === 'add')
    return (
      <div
        data-diff-side={side}
        data-diff-line="add"
        className="flex min-w-0 items-start gap-1.5 bg-diff-add-bg px-2 py-0.5 text-diff-add-fg"
      >
        {body}
      </div>
    )
  if (line.kind === 'remove')
    return (
      <div
        data-diff-side={side}
        data-diff-line="remove"
        className="flex min-w-0 items-start gap-1.5 bg-diff-remove-bg px-2 py-0.5 text-diff-remove-fg"
      >
        {body}
      </div>
    )
  return (
    <div
      data-diff-side={side}
      data-diff-line={line.kind}
      className="flex min-w-0 items-start gap-1.5 bg-background px-2 py-0.5 text-muted-foreground"
    >
      {body}
    </div>
  )
}

export function SplitHunk({ hunk, hunkIndex, review, onExpandUnchanged, expandingGapKey }: HunkProps) {
  const { t } = useTranslation(['personal', 'inspector'])
  const rows = toSplitDiffRows(hunk.lines)
  const lineIndices = new Map(hunk.lines.map((line, index) => [line, index]))
  const beforeKey = hunkIndex + ':before'
  const afterKey = hunkIndex + ':after'
  return (
    <div data-slot="diff-hunk" data-diff-hunk="split" className="flex flex-col border-t">
      {Boolean(hunk.unchangedBefore && hunk.unchangedBefore > 0) && (
        <DiffUnchangedDivider
          count={hunk.unchangedBefore!}
          onExpand={onExpandUnchanged ? () => onExpandUnchanged(hunkIndex, 'before') : undefined}
          expanding={expandingGapKey === beforeKey}
        />
      )}
      {hunk.header && (
        <div className="border-b bg-sidebar px-3 py-1 text-xs text-muted-foreground">
          <code className="block truncate">{hunk.header}</code>
        </div>
      )}
      {rows.length > 0 && (
        <div
          tabIndex={0}
          role="region"
          aria-label={t('Diff hunk', { ns: 'inspector' })}
          className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <div className="flex min-w-full w-max flex-col">
            <div className="grid grid-cols-2 gap-1 border-b bg-sidebar text-xs text-muted-foreground">
              <span className="px-2 py-1 font-medium">{t('Before')}</span>
              <span className="px-2 py-1 font-medium">{t('After')}</span>
            </div>
            <div className="flex flex-col py-0.5">
              {rows.map((row, index) => {
                const before = row.left?.kind === 'remove' && row.left.oldLine
                const after = row.right?.newLine
                const left =
                  before && row.left
                    ? review?.(before, 'old', String(before), {
                        line: row.left,
                        hunk,
                        lineIndex: lineIndices.get(row.left) ?? 0,
                      })
                    : null
                const right =
                  after && row.right
                    ? review?.(after, 'new', String(after), {
                        line: row.right,
                        hunk,
                        lineIndex: lineIndices.get(row.right) ?? 0,
                      })
                    : null
                return (
                  <Fragment key={(row.left?.oldLine ?? '') + ':' + (after ?? '') + ':' + index}>
                    <div data-diff-split-row="true" className="grid grid-cols-2 gap-1">
                      <SplitCell line={row.left} side="before" action={left?.trigger} />
                      <SplitCell line={row.right} side="after" action={right?.trigger} />
                    </div>
                    {left?.inline}
                    {right?.inline}
                  </Fragment>
                )
              })}
            </div>
          </div>
        </div>
      )}
      {Boolean(hunk.unchangedAfter && hunk.unchangedAfter > 0) && (
        <DiffUnchangedDivider
          count={hunk.unchangedAfter!}
          onExpand={onExpandUnchanged ? () => onExpandUnchanged(hunkIndex, 'after') : undefined}
          expanding={expandingGapKey === afterKey}
        />
      )}
    </div>
  )
}
