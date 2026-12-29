import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ConfirmActionModal } from './controls'
import { canonicalView } from './desktopMenuCommands'
import { closingWorkAreaEdits, type WorkAreaTab } from './workAreaModel'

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
  tabs: string[],
  active: string,
  homeBotView: string | undefined,
  replace: (remaining: string[], next: string) => Promise<void>,
) {
  // Only index edited documents. Their text and mutation state stay in the keyed editors.
  const [edits, setEdits] = useState(() => new Map<string, DraftTab[]>())
  const [pending, setPending] = useState<CloseRequest | null>(null)
  const track = useCallback((owner: string, tabs: WorkAreaTab[]) => {
    const drafts = closingWorkAreaEdits(tabs, { type: 'closeAll' })
    setEdits((previous) => {
      if (!drafts.length && !previous.has(owner)) return previous
      const next = new Map(previous)
      if (drafts.length) next.set(owner, drafts)
      else next.delete(owner)
      return next
    })
  }, [])

  useEffect(() => {
    if (!edits.size) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [edits.size])

  const open = [...edits].filter(([id]) => tabs.includes(canonicalView(id, homeBotView)))
  const closing = (remaining: string[]) =>
    open.flatMap(([owner, documents]) =>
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
    owners: open.map(([owner]) => owner),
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
