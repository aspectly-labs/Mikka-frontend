import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Button, Kbd, KbdGroup } from '@mikka/ui'
import '@mikka/ui/theme.css'

function Catalog() {
  const [dark, setDark] = useState(false)
  return (
    <main className="mx-auto grid max-w-xl gap-6 p-6">
      <h1 className="text-lg font-semibold">共享组件</h1>
      <section className="flex flex-wrap items-center gap-4" aria-label="按钮">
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
      </section>
      <section className="flex flex-wrap items-center gap-4" aria-label="快捷键" dir="rtl">
        <Kbd>I</Kbd>
        <KbdGroup keys={['Shift', 'Enter']} />
      </section>
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<Catalog />)
