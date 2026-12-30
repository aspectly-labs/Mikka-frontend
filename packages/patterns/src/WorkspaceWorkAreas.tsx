import { lazy, Suspense, useCallback, useEffect, useState, type Dispatch, type ReactNode } from 'react'
import type { Bot } from '@mikka/client'
import { useTranslation } from 'react-i18next'
import { ConfirmActionModal } from './controls'
import { canonicalView } from './desktopMenuCommands'
import {
  closingWorkAreaEdits,
  isWorkAreaAccessDenied,
  workAreaReducer,
  type WorkAreaAction,
  type WorkAreaState,
  type WorkAreaTab,
} from './workAreaModel'

const WorkAreaArtifactPane = lazy(() => import('./WorkAreaArtifactPane'))

type WorkArea = {
  workArea: WorkAreaState
  active?: boolean
  dispatch?: Dispatch<WorkAreaAction>
  show?: (body: ReactNode) => void
}

type DraftTab = Pick<Extract<WorkAreaTab, { kind: 'artifact' }>, 'id' | 'title' | 'edit'>

export function DiscardWorkAreaChanges({
  drafts,
  onCancel,
  onConfirm,
}: {
  drafts: DraftTab[]
  onCancel: () => void
  onConfirm: () => void
}) {
  const { t } = useTranslation('inspector')
  if (drafts.some((tab) => tab.edit === 'saving')) {
    return (
      <p role="status" data-slot="work-area-saving" className="px-3 py-1 text-xs text-muted-foreground">
        {t('Saving…')}
      </p>
    )
  }
  return (
    <ConfirmActionModal
      slot="work-area-discard-confirm"
      title={t('Discard unsaved changes?')}
      description={t('You will lose your edits to the following documents.')}
      confirmLabel={t('Discard and close')}
      pendingLabel={t('Saving…')}
      isPending={false}
      banner={
        <ul className="flex flex-col gap-1 text-sm wrap-anywhere">
          {drafts.map((tab) => (
            <li key={tab.id}>{tab.title}</li>
          ))}
        </ul>
      }
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  )
}

type CloseRequest = { active: string; tabsKey: string; remaining: string[]; next: string }

export function useWorkspaceWorkAreas(
  scope: string,
  bots: { data?: Bot[]; error: unknown },
  tabs: string[],
  inactive: string[],
  active: string,
  homeBotView: string | undefined,
  replace: (remaining: string[], next: string) => Promise<void>,
) {
  // The editors live with the scoped workspace. A panel supplies readers only
  // while mounted, and detaching it keeps only owners with outstanding edits.
  const [areas, setAreas] = useState(() => new Map<string, WorkArea>())
  const [pending, setPending] = useState<CloseRequest | null>(null)
  const track = useCallback((owner: string, change?: WorkArea | WorkAreaAction) => {
    setAreas((previous) => {
      const current = previous.get(owner)
      let area: WorkArea
      if (change && 'workArea' in change) area = change
      else {
        if (!current) return previous
        area = { workArea: change ? workAreaReducer(current.workArea, change) : current.workArea }
      }
      const keep = area.workArea.tabs.some((tab) => tab.kind === 'artifact' && (area.active || tab.edit))
      if (!keep && !current) return previous
      const next = new Map(previous)
      if (keep) next.set(owner, area)
      else next.delete(owner)
      return next
    })
  }, [])

  // A Factory switch hides tabs without closing their edited documents.
  const retained = [...tabs, ...inactive]
  const open = [...areas].filter(
    ([id]) =>
      retained.includes(canonicalView(id, homeBotView)) &&
      (id.startsWith('thread:') ||
        (!isWorkAreaAccessDenied(bots.error) && bots.data?.some((bot) => 'bot:' + bot.id === id))),
  )
  if (open.length !== areas.size) setAreas(new Map(open))
  const edits = open.flatMap(([owner, { workArea }]) => {
    const documents = closingWorkAreaEdits(workArea.tabs, { type: 'closeAll' })
    return documents.length ? [{ owner, documents }] : []
  })
  useEffect(() => {
    if (!edits.length) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [edits.length])

  const closing = (remaining: string[]) =>
    edits.flatMap(({ owner, documents }) =>
      !tabs.includes(canonicalView(owner, homeBotView)) ||
      remaining.includes(canonicalView(owner, homeBotView))
        ? []
        : documents.map((tab) => ({ ...tab, id: JSON.stringify([owner, tab.id]) })),
    )
  const tabsKey = tabs.join('\0')
  const drafts = pending ? closing(pending.remaining) : []
  if (pending && (pending.active !== active || pending.tabsKey !== tabsKey || !drafts.length))
    setPending(null)

  async function finish(confirm: boolean) {
    setPending(null)
    if (confirm && pending) await replace(pending.remaining, pending.next)
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>('[data-slot="workspace-tab-bar"] button[aria-current="page"]')
        ?.focus(),
    )
  }

  return {
    owners: edits.map(({ owner }) => owner),
    areas,
    editors: open.flatMap(([owner, { workArea, active, dispatch, show }]) =>
      workArea.tabs.map(
        (tab) =>
          tab.kind === 'artifact' &&
          (active || tab.edit) && (
            <Suspense key={JSON.stringify([workArea.resetKey, tab.id])} fallback={null}>
              <WorkAreaArtifactPane
                scope={scope}
                tab={tab}
                dispatch={dispatch ?? ((action) => track(owner, action))}
                show={workArea.activeId === tab.id ? show : undefined}
              />
            </Suspense>
          ),
      ),
    ),
    track,
    replace: async (remaining: string[], next: string) => {
      if (!closing(remaining).length) return replace(remaining, next)
      setPending({ active, tabsKey, remaining, next })
    },
    confirmation: pending && (
      <DiscardWorkAreaChanges drafts={drafts} onCancel={() => finish(false)} onConfirm={() => finish(true)} />
    ),
  }
}
