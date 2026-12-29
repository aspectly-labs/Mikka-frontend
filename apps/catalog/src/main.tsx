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
    <section className="flex flex-wrap items-center gap-3" aria-label="通知演示">
      <Button
        variant="outline"
        onClick={() => {
          setStatus('')
          toast.notify({
            title: '已归档线程',
            description: '可随时撤销此操作',
            tone: 'success',
            actionLabel: '撤销',
            onAction: () => setStatus('已撤销'),
          })
        }}
      >
        归档线程
      </Button>
      <Button
        variant="outline"
        onClick={() => {
          toast.error('保存失败', { description: '请稍后重试' })
        }}
      >
        错误提示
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
      <h1 className="text-lg font-semibold">共享组件</h1>
      <section className="flex flex-wrap items-center gap-3" aria-label="按钮">
        <Button
          variant="primary"
          aria-pressed={dark}
          onClick={() => {
            document.documentElement.classList.toggle('dark', !dark)
            setDark(!dark)
          }}
        >
          深色模式
        </Button>
        <Button variant="primary" disabled>
          不可用
        </Button>
        <Button variant="ghost">次要操作</Button>
        <Button variant="destructive">删除</Button>
      </section>
      <section className="flex flex-wrap items-center gap-4" aria-label="快捷键" dir="rtl">
        <Kbd>I</Kbd>
        <KbdGroup keys={['Shift', 'Enter']} />
      </section>
      <section className="flex flex-col gap-3" aria-label="开关">
        <Switch
          label="自动归档"
          description="完成后自动整理线程"
          checked={autoArchive}
          onCheckedChange={setAutoArchive}
        />
        <Switch label="紧凑模式" align="start" size="sm" checked={compact} onCheckedChange={setCompact} />
      </section>
      <section className="flex flex-wrap items-center gap-3" aria-label="提示与浮层">
        <Tooltip content="命令面板" shortcut={['⌘', 'K']}>
          <Button variant="outline">快捷操作</Button>
        </Tooltip>
        <Popover trigger="筛选条件" title="环境筛选" description="选择展示范围" closeLabel="关闭">
          <p className="text-xs text-muted-foreground">当前范围：全部线程</p>
        </Popover>
      </section>
      <ToastDemo />
      <section className="flex flex-col gap-2" aria-label="文件树">
        <TreeView
          label="工作区文件"
          items={FILE_TREE}
          defaultExpanded={['src']}
          value={selectedFile}
          onValueChange={setSelectedFile}
        />
        <p data-slot="tree-selection" className="text-xs text-muted-foreground">
          {selectedFile ?? '未选择'}
        </p>
      </section>
      <section className="flex flex-col gap-3" aria-label="用量与进度">
        <Meter label="存储用量" value={68} showValue tone="working" />
        <ProgressBar
          label="构建进度"
          value={progress}
          showValue
          tone={progress >= 100 ? 'success' : 'working'}
        />
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={() => setProgress((current) => (current >= 100 ? 40 : Math.min(100, current + 30)))}
          >
            推进进度
          </Button>
        </div>
        <ProgressBar label="同步中" value={null} tone="default" />
      </section>
    </main>
  )
}

function Catalog() {
  return (
    <TooltipProvider>
      <ToastProvider>
        <CatalogContent />
        <Toaster label="通知" closeLabel="关闭" />
      </ToastProvider>
    </TooltipProvider>
  )
}

createRoot(document.getElementById('root')!).render(<Catalog />)
