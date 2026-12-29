import { useEffect, useReducer, useRef, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, DropdownMenu } from '@mikka/ui'
import { Code2, FileCode2, FileSpreadsheet, FileText, Image, PanelRight, X } from 'lucide-react'
import { formatArtifactTitle } from './artifactHelpers'
import { Icon } from './controls'
import {
  INSPECTOR_TAB_ID,
  artifactTabId,
  fileBaseName,
  fileTabId,
  inferArtifactPreviewKind,
  initialWorkAreaState,
  workAreaReducer,
  type WorkAreaAction,
  type WorkAreaFileEntry,
  type WorkAreaState,
  type WorkAreaTab,
} from './workAreaModel'

export { INSPECTOR_TAB_ID, type WorkAreaAction, type WorkAreaFileEntry, type WorkAreaState, type WorkAreaTab }

export function artifactToWorkAreaTab(artifact: {
  id: string
  title: string
  kind: string
  latestVersion: number
}): WorkAreaTab {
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

export function useWorkAreaState(resetKey: string, request?: { seq: number; tab: WorkAreaTab }) {
  const [workArea, dispatch] = useReducer(workAreaReducer, resetKey, initialWorkAreaState)
  const handledSeq = useRef(0)
  if (workArea.resetKey !== resetKey) dispatch({ type: 'reset', resetKey })

  useEffect(() => {
    if (!request || request.seq === handledSeq.current) return
    handledSeq.current = request.seq
    dispatch({ type: 'open', tab: request.tab })
  }, [request])

  useEffect(() => {
    if (workArea.activeId === INSPECTOR_TAB_ID) return
    const onKeyDown = (event: KeyboardEvent | globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (
        document.querySelector(
          '[data-slot="dialog-content"]:not([hidden]), [data-slot="select-content"][data-open], [data-slot="dropdown-menu-content"][data-open], [role="dialog"]:not([hidden]), [role="alertdialog"]:not([hidden])',
        )
      )
        return
      const activeEl = document.activeElement
      if (activeEl instanceof HTMLElement && activeEl.closest('[data-slot="artifact-editor"]')) return
      dispatch({ type: 'select', id: INSPECTOR_TAB_ID })
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [workArea.activeId])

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

function workAreaTabIcon(tab: WorkAreaTab) {
  if (tab.kind === 'image') return Image
  if (tab.kind === 'artifact') {
    const preview = inferArtifactPreviewKind(tab.title, tab.artifactKind ?? 'markdown', tab.format)
    if (preview === 'html') return Code2
    if (preview === 'csv') return FileSpreadsheet
    if (preview === 'code') return FileCode2
    if (preview === 'image') return Image
    return FileText
  }
  const preview = inferArtifactPreviewKind(tab.path, 'markdown')
  if (preview === 'csv') return FileSpreadsheet
  if (preview === 'image') return Image
  if (preview === 'code') return FileCode2
  return FileText
}

function buildWorkAreaTabMenu(
  tabId: string,
  tabCount: number,
  t: ReturnType<typeof useTranslation<'inspector'>>['t'],
  onClose: (id: string) => void,
  onCloseOthers?: (id: string) => void,
  onCloseAll?: () => void,
) {
  const items: { id: string; label: string; action: () => void }[] = [
    { id: 'close', label: t('Close tab', { ns: 'shell' }), action: () => onClose(tabId) },
  ]
  if (onCloseOthers && tabCount > 1) {
    items.push({
      id: 'others',
      label: t('Close other tabs', { ns: 'shell' }),
      action: () => onCloseOthers(tabId),
    })
  }
  if (onCloseAll && tabCount > 1) {
    items.push({ id: 'all', label: t('Close all tabs'), action: onCloseAll })
  }
  return items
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
  const refs = useRef(new Map<string, HTMLButtonElement>())
  const allIds = [INSPECTOR_TAB_ID, ...tabs.map((tab) => tab.id)]
  const rootLabel = inspectorLabel ?? t('Inspector')

  const focusTab = (id: string) => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => refs.current.get(id)?.focus())
    }
  }

  function handleKeyDown(event: KeyboardEvent, index: number, id: string) {
    if (event.nativeEvent.isComposing) return
    const { key } = event
    if (key === 'Delete' && id !== INSPECTOR_TAB_ID && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault()
      onClose(id)
      const fallback = allIds[index + 1] ?? allIds[index - 1] ?? INSPECTOR_TAB_ID
      focusTab(fallback)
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
      className="work-area-tabs capy-scroll flex items-center gap-1 overflow-x-auto border-b pb-2"
    >
      <div
        data-slot="work-area-tab"
        data-tab-kind="inspector"
        data-active={activeId === INSPECTOR_TAB_ID || undefined}
        className="work-area-tab shrink-0"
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
      {tabs.map((tab, idx) => {
        const active = activeId === tab.id
        const Symbol = workAreaTabIcon(tab)
        const menuItems = buildWorkAreaTabMenu(tab.id, tabs.length, t, onClose, onCloseOthers, onCloseAll)
        return (
          <DropdownMenu key={tab.id} label={tab.title} context items={menuItems}>
            <div
              data-slot="work-area-tab"
              data-tab-kind={tab.kind}
              data-active={active || undefined}
              className="work-area-tab shrink-0"
            >
              <Button
                ref={(node) => {
                  if (node) refs.current.set(tab.id, node)
                  else refs.current.delete(tab.id)
                }}
                aria-current={active ? 'page' : undefined}
                title={tab.kind === 'file' ? tab.path : tab.title}
                onKeyDown={(event) => handleKeyDown(event, idx + 1, tab.id)}
                onClick={() => onSelect(tab.id)}
              >
                <Symbol aria-hidden="true" />
                <span className="work-area-tab-label truncate">{tab.title}</span>
              </Button>
              <Icon
                label={t('Close {{name}}', { ns: 'shell', name: tab.title })}
                action={() => onClose(tab.id)}
              >
                <X aria-hidden="true" />
              </Icon>
            </div>
          </DropdownMenu>
        )
      })}
    </nav>
  )
}
