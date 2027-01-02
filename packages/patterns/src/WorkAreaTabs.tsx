import { useEffect, useReducer, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, DropdownMenu } from '@mikka/ui'
import {
  Code2,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Image,
  MoreHorizontal,
  PanelRight,
  X,
} from 'lucide-react'
import { formatArtifactTitle } from './artifactHelpers'
import { Icon } from './controls'
import {
  INSPECTOR_TAB_ID,
  artifactTabId,
  fileBaseName,
  fileTabId,
  inferArtifactPreviewKind,
  initialWorkAreaState,
  truncateMiddle,
  workAreaReducer,
  type ArtifactListRow,
  type WorkAreaAction,
  type WorkAreaFileEntry,
  type WorkAreaPreviewKind,
  type WorkAreaState,
  type WorkAreaTab,
} from './workAreaModel'

export { INSPECTOR_TAB_ID, type WorkAreaAction, type WorkAreaFileEntry, type WorkAreaState, type WorkAreaTab }

export function artifactToWorkAreaTab(artifact: ArtifactListRow): WorkAreaTab {
  return {
    id: artifactTabId(artifact.id),
    kind: 'artifact',
    artifactId: artifact.id,
    title: formatArtifactTitle(artifact.title),
    artifactKind: artifact.kind,
    latestVersion: artifact.latestVersion,
  }
}

export function fileToWorkAreaTab(file: WorkAreaFileEntry): WorkAreaTab {
  return {
    id: fileTabId(file.path),
    kind: 'file',
    path: file.path,
    title: fileBaseName(file.path),
    status: file.status,
  }
}

export function useWorkAreaState(resetKey: string, visible: boolean, retained?: WorkAreaState) {
  const [workArea, dispatch] = useReducer(
    workAreaReducer,
    resetKey,
    (key) => retained ?? initialWorkAreaState(key),
  )
  if (workArea.resetKey !== resetKey) dispatch({ type: 'reset', resetKey })

  useEffect(() => {
    if (!visible || workArea.activeId === INSPECTOR_TAB_ID) return
    const onKeyDown = (event: KeyboardEvent | globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (
        document.querySelector(
          '[data-slot="dialog-content"]:not([hidden]), [data-slot="select-content"][data-open], [data-slot="dropdown-menu-content"][data-open], [role="dialog"]:not([hidden]), [role="alertdialog"]:not([hidden])',
        )
      )
        return
      const activeEl = document.activeElement
      if (
        activeEl instanceof HTMLElement &&
        activeEl.closest('input, textarea, select, [contenteditable="true"], [data-slot="artifact-editor"]')
      )
        return
      dispatch({ type: 'select', id: INSPECTOR_TAB_ID })
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [visible, workArea.activeId])

  return [workArea, dispatch] as const
}

export type WorkAreaTabsProps = {
  tabs: readonly WorkAreaTab[]
  activeId: string
  inspectorLabel?: string
  onSelect: (id: string) => void
  onClose: (id: string) => void
  onCloseOthers?: (id: string) => void
  onCloseAll?: () => void
}

export type ArtifactChipItem = {
  key: string
  title: string
  previewKind: WorkAreaPreviewKind
  onOpen: () => void
}

export function previewKindIcon(preview: WorkAreaPreviewKind) {
  if (preview === 'html') return Code2
  if (preview === 'csv') return FileSpreadsheet
  if (preview === 'code') return FileCode2
  if (preview === 'image') return Image
  return FileText
}

function workAreaTabIcon(tab: WorkAreaTab) {
  if (tab.kind === 'image') return Image
  const preview =
    tab.kind === 'artifact'
      ? inferArtifactPreviewKind(tab.title, tab.artifactKind ?? 'markdown', tab.format)
      : inferArtifactPreviewKind(tab.path, 'markdown')
  return previewKindIcon(preview)
}

export function ArtifactChips({ items, slot }: { items: readonly ArtifactChipItem[]; slot?: string }) {
  if (items.length === 0) return null
  return (
    <div data-slot={slot ?? 'work-area-artifact-chips'} className="work-area-chips flex flex-wrap gap-1.5">
      {items.map((item) => {
        const Symbol = previewKindIcon(item.previewKind)
        return (
          <Button key={item.key} variant="ghost" title={item.title} onClick={item.onOpen}>
            <span
              aria-hidden="true"
              data-preview-kind={item.previewKind}
              className="inline-flex shrink-0 items-center"
            >
              <Symbol aria-hidden="true" />
            </span>
            <span className="truncate">{truncateMiddle(item.title, 30)}</span>
          </Button>
        )
      })}
    </div>
  )
}

type InspectorTranslate = ReturnType<typeof useTranslation<'inspector'>>['t']

export function buildWorkAreaTabMenu(
  tabId: string,
  tabCount: number,
  t: InspectorTranslate,
  onClose: (id: string) => void,
  onCloseOthers?: (id: string) => void,
  onCloseAll?: () => void,
  saving: readonly string[] = [],
) {
  const items: { id: string; label: string; action: () => void; disabled: boolean }[] = [
    {
      id: 'close',
      label: t('Close tab', { ns: 'shell' }),
      action: () => onClose(tabId),
      disabled: saving.includes(tabId),
    },
  ]
  if (onCloseOthers && tabCount > 1) {
    items.push({
      id: 'others',
      label: t('Close other tabs', { ns: 'shell' }),
      action: () => onCloseOthers(tabId),
      disabled: saving.some((id) => id !== tabId),
    })
  }
  if (onCloseAll && tabCount > 1) {
    items.push({ id: 'all', label: t('Close all tabs'), action: onCloseAll, disabled: saving.length > 0 })
  }
  return items
}

function buildWorkAreaStripMenu(
  saving: readonly string[],
  activeId: string,
  tabs: readonly WorkAreaTab[],
  t: InspectorTranslate,
  onClose: (id: string) => void,
  onCloseOthers?: (id: string) => void,
  onCloseAll?: () => void,
) {
  const activeTab = activeId !== INSPECTOR_TAB_ID ? tabs.find((tab) => tab.id === activeId) : undefined
  if (activeTab) {
    return buildWorkAreaTabMenu(activeTab.id, tabs.length, t, onClose, onCloseOthers, onCloseAll, saving)
  }
  if (onCloseAll && tabs.length > 0) {
    return [{ id: 'all', label: t('Close all tabs'), action: onCloseAll, disabled: saving.length > 0 }]
  }
  return []
}

function useWorkAreaStripOverflow(
  stripRef: RefObject<HTMLDivElement | null>,
  refs: RefObject<Map<string, HTMLButtonElement>>,
  activeId: string,
  tabCount: number,
) {
  const [overflow, setOverflow] = useState({ start: false, end: false })

  useEffect(() => {
    const strip = stripRef.current
    if (!strip) return
    const measure = () => {
      const offset = Math.abs(strip.scrollLeft)
      const start = offset > 1
      const end = strip.scrollWidth - strip.clientWidth - offset > 1
      setOverflow((prev) => (prev.start === start && prev.end === end ? prev : { start, end }))
    }
    if (activeId !== INSPECTOR_TAB_ID) {
      const activeButton = refs.current.get(activeId)
      if (activeButton) {
        const tabBox = (
          activeButton.closest<HTMLElement>('[data-slot="work-area-tab"]') ?? activeButton
        ).getBoundingClientRect()
        const view = strip.getBoundingClientRect()
        if (tabBox.left < view.left + 20) strip.scrollLeft -= view.left + 20 - tabBox.left + 4
        else if (tabBox.right > view.right - 20) strip.scrollLeft += tabBox.right - view.right + 24
      }
    }
    measure()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    observer?.observe(strip)
    strip.addEventListener('scroll', measure, { passive: true })
    return () => {
      observer?.disconnect()
      strip.removeEventListener('scroll', measure)
    }
  }, [stripRef, refs, activeId, tabCount])

  return overflow
}

function WorkAreaTabItem({
  saving,
  tab,
  index,
  active,
  tabCount,
  t,
  refs,
  onSelect,
  onClose,
  onCloseOthers,
  onCloseAll,
  onKeyDown,
}: {
  saving: readonly string[]
  tab: WorkAreaTab
  index: number
  active: boolean
  tabCount: number
  t: InspectorTranslate
  refs: RefObject<Map<string, HTMLButtonElement>>
  onSelect: (id: string) => void
  onClose: (id: string) => void
  onCloseOthers?: (id: string) => void
  onCloseAll?: () => void
  onKeyDown: (event: KeyboardEvent, index: number, id: string) => void
}) {
  const Symbol = workAreaTabIcon(tab)
  const menuItems = buildWorkAreaTabMenu(tab.id, tabCount, t, onClose, onCloseOthers, onCloseAll, saving)
  const edit = tab.kind === 'artifact' ? tab.edit : undefined
  const status = edit === 'saving' ? t('Saving…') : t('Unsaved', { ns: 'planning' })
  return (
    <DropdownMenu label={tab.title} context items={menuItems}>
      <div
        data-slot="work-area-tab"
        data-tab-kind={tab.kind}
        data-active={active || undefined}
        className="work-area-tab relative flex shrink-0 items-center rounded-md border border-transparent text-muted-foreground hover:text-foreground"
      >
        <Button
          ref={(node) => {
            if (node) refs.current.set(tab.id, node)
            else refs.current.delete(tab.id)
          }}
          aria-current={active ? 'page' : undefined}
          title={tab.kind === 'file' ? tab.path : edit ? tab.title + ' · ' + status : tab.title}
          onKeyDown={(event) => onKeyDown(event, index, tab.id)}
          onClick={() => onSelect(tab.id)}
        >
          {edit ? (
            <span
              aria-hidden="true"
              data-slot="work-area-tab-edit"
              className="size-1.5 shrink-0 rounded-full bg-foreground"
            />
          ) : (
            <Symbol aria-hidden="true" />
          )}
          <span className="work-area-tab-label truncate">{truncateMiddle(tab.title, 16)}</span>
        </Button>
        {edit && (
          <span className="sr-only" role="status">
            {status}
          </span>
        )}
        <Icon
          label={t('Close {{name}}', { ns: 'shell', name: tab.title })}
          action={() => onClose(tab.id)}
          disabled={edit === 'saving'}
        >
          <X aria-hidden="true" />
        </Icon>
      </div>
    </DropdownMenu>
  )
}

export function WorkAreaTabs({
  tabs,
  activeId,
  inspectorLabel,
  onSelect,
  onClose,
  onCloseOthers,
  onCloseAll,
}: WorkAreaTabsProps) {
  const { t } = useTranslation('inspector')
  const stripRef = useRef<HTMLDivElement>(null)
  const refs = useRef(new Map<string, HTMLButtonElement>())
  const allIds = [INSPECTOR_TAB_ID, ...tabs.map((tab) => tab.id)]
  const rootLabel = inspectorLabel ?? t('Inspector')
  const overflow = useWorkAreaStripOverflow(stripRef, refs, activeId, tabs.length)
  const saving = tabs.filter((tab) => tab.kind === 'artifact' && tab.edit === 'saving').map((tab) => tab.id)
  const stripMenuItems = buildWorkAreaStripMenu(saving, activeId, tabs, t, onClose, onCloseOthers, onCloseAll)

  const focusTab = (id: string) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => refs.current.get(id)?.focus({ preventScroll: true }))
    }
  }

  function handleKeyDown(event: KeyboardEvent, index: number, id: string) {
    if (event.nativeEvent.isComposing) return
    const { key } = event
    if (
      (key === 'Delete' || key === 'Backspace') &&
      id !== INSPECTOR_TAB_ID &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey
    ) {
      event.preventDefault()
      onClose(id)
      return
    }
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return
    event.preventDefault()
    const nextIndex =
      key === 'Home' ? 0 : key === 'End' ? allIds.length - 1 : index + (key === 'ArrowRight' ? 1 : -1)
    const target = allIds[(nextIndex + allIds.length) % allIds.length]
    onSelect(target)
    focusTab(target)
  }

  return (
    <nav
      data-slot="work-area-tabs"
      aria-label={t('Work area tabs')}
      className="flex min-h-11 items-center gap-1 rounded-lg border bg-muted/75 px-1.5 py-1.5"
    >
      <div
        data-slot="work-area-tab"
        data-tab-kind="inspector"
        data-active={activeId === INSPECTOR_TAB_ID || undefined}
        className="work-area-tab relative flex shrink-0 items-center rounded-md border border-transparent text-muted-foreground hover:text-foreground"
      >
        <Button
          ref={(node) => {
            if (node) refs.current.set(INSPECTOR_TAB_ID, node)
            else refs.current.delete(INSPECTOR_TAB_ID)
          }}
          aria-current={activeId === INSPECTOR_TAB_ID ? 'page' : undefined}
          onKeyDown={(event) => handleKeyDown(event, 0, INSPECTOR_TAB_ID)}
          onClick={() => onSelect(INSPECTOR_TAB_ID)}
        >
          <PanelRight aria-hidden="true" />
          <span className="truncate">{rootLabel}</span>
        </Button>
      </div>
      {tabs.length > 0 && (
        <span aria-hidden="true" data-slot="work-area-tab-divider" className="h-4 w-px shrink-0 bg-border" />
      )}
      <div
        ref={stripRef}
        data-slot="work-area-tab-strip"
        data-more-start={overflow.start || undefined}
        data-more-end={overflow.end || undefined}
        className="work-area-tab-strip flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
      >
        {tabs.map((tab, idx) => (
          <WorkAreaTabItem
            key={tab.id}
            saving={saving}
            tab={tab}
            index={idx + 1}
            active={activeId === tab.id}
            tabCount={tabs.length}
            t={t}
            refs={refs}
            onSelect={onSelect}
            onClose={onClose}
            onCloseOthers={onCloseOthers}
            onCloseAll={onCloseAll}
            onKeyDown={handleKeyDown}
          />
        ))}
      </div>
      {stripMenuItems.length > 0 && (
        <div data-slot="work-area-tab-menu" className="work-area-tab-menu shrink-0">
          <DropdownMenu
            label={t('More tabs', { ns: 'shell' })}
            variant="icon"
            align="end"
            items={stripMenuItems}
          >
            <MoreHorizontal aria-hidden="true" />
          </DropdownMenu>
        </div>
      )}
    </nav>
  )
}
