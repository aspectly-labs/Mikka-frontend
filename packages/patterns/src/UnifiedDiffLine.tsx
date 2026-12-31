import type { ReactNode } from 'react'
import type { DiffLine } from './diffParsing'

export function UnifiedDiffLine({ line, action }: { line: DiffLine; action?: ReactNode }) {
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
