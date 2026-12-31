import { useEffect, useState, type ComponentProps } from 'react'
import { useTranslation, type UseTranslationResponse } from 'react-i18next'
import { describeError, loadDesktopShell, type DesktopEditorId, type DesktopShellResult } from '@mikka/client'
import { DropdownMenu } from '@mikka/ui'
import { ChevronDown, Code2, Copy, ExternalLink, FolderOpen, GitBranch, Terminal } from 'lucide-react'
import { useCopyFeedback } from './useCopyFeedback'
import { DESKTOP_EDITOR_CHOICES, SHELL_ERROR_LABEL_KEYS, type WorkspaceOpenTarget } from './openInIdeModel'

type MenuItems = ComponentProps<typeof DropdownMenu>['items']
type InspectorTranslate = UseTranslationResponse<'inspector', undefined>['t']

export function buildOpenInIdeMenuItems({
  target,
  onOpenEditor,
  onOpenTerminal,
  onReveal,
  onCopyPath,
  onCopyCheckout,
  t,
}: {
  target: WorkspaceOpenTarget
  onOpenEditor: (editor: DesktopEditorId) => void
  onOpenTerminal: () => void
  onReveal: () => void
  onCopyPath: () => void
  onCopyCheckout: () => void
  t: InspectorTranslate
}): MenuItems {
  const items: MenuItems = []
  if (target.canOpenLocally && target.localPath) {
    for (const choice of DESKTOP_EDITOR_CHOICES) {
      items.push({
        id: choice.id,
        label: t(choice.labelKey),
        icon: <Code2 aria-hidden="true" />,
        action: () => onOpenEditor(choice.editor),
      })
    }
    items.push({
      id: 'terminal',
      label: t('Open in Terminal'),
      icon: <Terminal aria-hidden="true" />,
      action: onOpenTerminal,
    })
    items.push({
      id: 'reveal',
      label: t(target.isMacPlatform ? 'Reveal in Finder' : 'Reveal in folder'),
      icon: <FolderOpen aria-hidden="true" />,
      action: onReveal,
    })
    if (target.copyPath || target.gitCheckoutCommand) {
      items.push({ kind: 'separator', id: 'sep-copy' })
    }
  }
  if (target.copyPath) {
    items.push({
      id: 'copy-path',
      label: t('Copy path'),
      icon: <Copy aria-hidden="true" />,
      action: onCopyPath,
    })
  }
  if (target.gitCheckoutCommand) {
    items.push({
      id: 'copy-checkout',
      label: t('Copy git checkout'),
      icon: <GitBranch aria-hidden="true" />,
      action: onCopyCheckout,
    })
  }
  return items
}

export function OpenInIdeMenu({ target, label }: { target: WorkspaceOpenTarget; label?: string }) {
  const { t } = useTranslation('inspector')
  const copyFeedback = useCopyFeedback()
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    if (!errorMessage) return
    const timer = setTimeout(() => setErrorMessage(null), 4000)
    return () => clearTimeout(timer)
  }, [errorMessage])

  async function runShellAction(work: () => Promise<DesktopShellResult>) {
    setErrorMessage(null)
    try {
      const result = await work()
      if (!result.ok) {
        setErrorMessage(t(SHELL_ERROR_LABEL_KEYS[result.code]))
      }
    } catch (error) {
      setErrorMessage(describeError(error) || t('Unable to open path'))
    }
  }

  async function copyWithNotice(text: string, message: string) {
    setErrorMessage(null)
    try {
      await navigator.clipboard.writeText(text)
      copyFeedback.announce(message)
    } catch {
      setErrorMessage(t('Copy failed', { ns: 'common' }))
    }
  }

  const items = buildOpenInIdeMenuItems({
    target,
    onOpenEditor: (editor) => {
      if (!target.localPath) return
      void runShellAction(async () =>
        (await loadDesktopShell()).openInDesktopEditor({
          path: target.localPath!,
          ...(target.filePath ? { filePath: target.filePath } : {}),
          editor,
        }),
      )
    },
    onOpenTerminal: () => {
      if (!target.localPath) return
      void runShellAction(async () =>
        (await loadDesktopShell()).openInDesktopTerminal({
          path: target.localPath!,
          ...(target.filePath ? { filePath: target.filePath } : {}),
        }),
      )
    },
    onReveal: () => {
      if (!target.localPath) return
      void runShellAction(async () =>
        (await loadDesktopShell()).revealDesktopPath({
          path: target.localPath!,
          ...(target.filePath ? { filePath: target.filePath } : {}),
        }),
      )
    },
    onCopyPath: () => {
      if (target.copyPath) void copyWithNotice(target.copyPath, t('Path copied'))
    },
    onCopyCheckout: () => {
      if (target.gitCheckoutCommand) void copyWithNotice(target.gitCheckoutCommand, t('Command copied'))
    },
    t,
  })

  if (!items.length) return null

  return (
    <div data-slot="open-in-ide" className="inline-flex shrink-0 items-center gap-1.5">
      <DropdownMenu
        label={label ?? t(target.filePath ? 'Open file actions' : 'Open workspace actions')}
        variant="outline"
        align="end"
        items={items}
      >
        <span className="inline-flex items-center gap-1.5 text-xs">
          {target.canOpenLocally ? <ExternalLink aria-hidden="true" /> : <Copy aria-hidden="true" />}
          <span>{target.canOpenLocally ? t('Open in') : t('Copy', { ns: 'settings' })}</span>
          <ChevronDown aria-hidden="true" />
        </span>
      </DropdownMenu>
      <span role="status" className="sr-only">
        {copyFeedback.statusText}
      </span>
      {errorMessage && (
        <span role="alert" data-slot="open-in-ide-error" className="text-xs text-destructive">
          {errorMessage}
        </span>
      )}
    </div>
  )
}
