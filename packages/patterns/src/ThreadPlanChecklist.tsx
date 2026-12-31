import { useTranslation } from 'react-i18next'
import type { ThreadPlanItem } from '@mikka/client'
import { Disclosure } from '@mikka/ui'
import { CircleCheck, LoaderCircle } from 'lucide-react'

function PlanStatusMark({ status }: { status: ThreadPlanItem['status'] }) {
  if (status === 'completed')
    return (
      <span
        aria-hidden="true"
        className="inline-flex size-3.5 shrink-0 items-center justify-center text-status-success"
      >
        <CircleCheck aria-hidden="true" />
      </span>
    )
  if (status === 'in_progress')
    return (
      <span
        aria-hidden="true"
        className="thinking-spinner inline-flex size-3.5 shrink-0 items-center justify-center text-status-working"
      >
        <LoaderCircle aria-hidden="true" />
      </span>
    )
  return (
    <span aria-hidden="true" className="inline-flex size-3.5 shrink-0 items-center justify-center">
      <span className="size-1.5 rounded-full border bg-background" />
    </span>
  )
}

export function PlanItemsList({
  items,
  slot = 'thread-plan-items',
}: {
  items: readonly ThreadPlanItem[]
  slot?: string
}) {
  return (
    <ol data-slot={slot} className="flex flex-col gap-1 text-xs">
      {items.map((item) => (
        <li
          key={item.id}
          data-slot="thread-plan-item"
          data-status={item.status}
          className="flex min-w-0 items-center gap-2"
        >
          <PlanStatusMark status={item.status} />
          {item.status === 'in_progress' ? (
            <span className="min-w-0 flex-1 truncate font-medium text-foreground">{item.text}</span>
          ) : (
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{item.text}</span>
          )}
        </li>
      ))}
    </ol>
  )
}

export function ThreadPlanChecklist({ items }: { items: readonly ThreadPlanItem[] | null | undefined }) {
  const { t } = useTranslation('factory')
  if (!items?.length) return null
  const completed = items.filter((item) => item.status === 'completed').length
  const current =
    items.find((item) => item.status === 'in_progress') ?? items.find((item) => item.status === 'pending')
  const progress = completed + '/' + items.length
  const summary = current ? current.text : t('All completed')

  return (
    <div
      data-slot="thread-plan-checklist"
      className="mb-2 rounded-xl border bg-card px-3 py-1.5 text-xs shadow-sm"
    >
      <Disclosure
        trigger={
          <span className="flex min-w-0 flex-1 items-center gap-2 text-xs">
            <span
              data-slot="thread-plan-progress"
              className="shrink-0 font-medium tabular-nums text-foreground"
            >
              {progress}
            </span>
            <span aria-hidden="true" className="text-muted-foreground">
              ·
            </span>
            <span data-slot="thread-plan-current" className="min-w-0 truncate text-muted-foreground">
              {summary}
            </span>
          </span>
        }
      >
        <div className="mt-2 border-t pt-2">
          <PlanItemsList items={items} />
        </div>
      </Disclosure>
    </div>
  )
}
