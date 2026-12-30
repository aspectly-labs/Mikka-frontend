import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Button,
  Kbd,
  KbdGroup,
  Meter,
  Popover,
  ProgressBar,
  Switch,
  ToastProvider,
  Toaster,
  Tooltip,
  TooltipProvider,
  TreeView,
  useToast,
} from '@mikka/ui'
import '@mikka/ui/theme.css'

const FILE_TREE = [
  {
    id: 'src',
    label: 'src',
    badge: '2',
    children: [
      { id: 'src/app.tsx', label: 'app.tsx' },
      {
        id: 'src/ui',
        label: 'ui',
        children: [{ id: 'src/ui/button.tsx', label: 'button.tsx' }],
      },
    ],
  },
  { id: 'readme', label: 'README.md' },
]

function ToastDemo() {
  const toast = useToast()
  const [status, setStatus] = useState('')
  return (
    <section className="flex flex-wrap items-center gap-3" aria-label="Toast notifications">
      <Button
        variant="outline"
        onClick={() => {
          setStatus('')
          toast.notify({
            title: 'Thread archived',
            description: 'Restore anytime',
            tone: 'success',
            actionLabel: 'Undo',
            onAction: () => setStatus('Restored'),
          })
        }}
      >
        Archive thread
      </Button>
      <Button
        variant="outline"
        onClick={() => {
          toast.error('Save failed', { description: 'Try again later' })
        }}
      >
        Error toast
      </Button>
      {status && (
        <span data-slot="toast-demo-status" className="text-xs text-muted-foreground">
          {status}
        </span>
      )}
    </section>
  )
}

function CatalogContent() {
  const [dark, setDark] = useState(false)
  const [autoArchive, setAutoArchive] = useState(true)
  const [compact, setCompact] = useState(false)
  const [selectedFile, setSelectedFile] = useState<string | null>('src/app.tsx')
  const [progress, setProgress] = useState(40)

  return (
    <main className="mx-auto grid max-w-xl gap-6 p-6">
      <h1 className="text-lg font-semibold">Shared primitives</h1>
      <section className="flex flex-wrap items-center gap-3" aria-label="Buttons">
        <Button
          variant="primary"
          aria-pressed={dark}
          onClick={() => {
            document.documentElement.classList.toggle('dark', !dark)
            setDark(!dark)
          }}
        >
          Dark mode
        </Button>
        <Button variant="primary" disabled>
          Disabled
        </Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="destructive">Delete</Button>
      </section>
      <section className="flex flex-wrap items-center gap-4" aria-label="Keyboard shortcuts" dir="rtl">
        <Kbd>I</Kbd>
        <KbdGroup keys={['Shift', 'Enter']} />
      </section>
      <section className="flex flex-col gap-3" aria-label="Switches">
        <Switch
          label="Auto-archive"
          description="Move finished threads out of the active list"
          checked={autoArchive}
          onCheckedChange={setAutoArchive}
        />
        <Switch label="Compact mode" align="start" size="sm" checked={compact} onCheckedChange={setCompact} />
      </section>
      <section className="flex flex-wrap items-center gap-3" aria-label="Tooltip and popover">
        <Tooltip content="Command palette" shortcut={['⌘', 'K']}>
          <Button variant="outline">Quick actions</Button>
        </Tooltip>
        <Popover
          trigger="Filter options"
          title="Environment scope"
          description="Choose which threads appear"
          closeLabel="Close"
        >
          <p className="text-xs text-muted-foreground">Scope: All threads</p>
        </Popover>
      </section>
      <ToastDemo />
      <section className="flex flex-col gap-2" aria-label="File tree">
        <TreeView
          label="Workspace files"
          items={FILE_TREE}
          defaultExpanded={['src']}
          value={selectedFile}
          onValueChange={setSelectedFile}
        />
        <p data-slot="tree-selection" className="text-xs text-muted-foreground">
          {selectedFile ?? 'None'}
        </p>
      </section>
      <section className="flex flex-col gap-3" aria-label="Usage and progress">
        <Meter label="Included credit" value={68} showValue tone="working" />
        <ProgressBar
          label="Build progress"
          value={progress}
          showValue
          tone={progress >= 100 ? 'success' : 'working'}
        />
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={() => setProgress((current) => (current >= 100 ? 40 : Math.min(100, current + 30)))}
          >
            Advance progress
          </Button>
        </div>
        <ProgressBar label="Syncing" value={null} tone="default" />
      </section>
    </main>
  )
}

function Catalog() {
  return (
    <TooltipProvider>
      <ToastProvider>
        <CatalogContent />
        <Toaster label="Notifications" closeLabel="Close" />
      </ToastProvider>
    </TooltipProvider>
  )
}

createRoot(document.getElementById('root')!).render(<Catalog />)
