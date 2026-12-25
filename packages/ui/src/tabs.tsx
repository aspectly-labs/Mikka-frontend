import type { ReactNode } from 'react'
import { Tabs as Primitive, TabsList, TabsTab } from '@ui-sdk/react/tabs'

export function Tabs({
  label,
  value,
  change,
  items,
  orientation = 'horizontal',
}: {
  label: string
  value: string
  change: (value: string) => void
  orientation?: 'horizontal' | 'vertical'
  items: { id: string; label: ReactNode; disabled?: boolean }[]
}) {
  return (
    <Primitive
      value={value}
      orientation={orientation}
      onValueChange={(next) => {
        if (next) change(next)
      }}
    >
      <TabsList
        aria-label={label}
        className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-muted p-1 text-foreground"
      >
        {items.map((item) => (
          <TabsTab key={item.id} value={item.id} disabled={item.disabled} className="btn text-xs">
            {item.label}
          </TabsTab>
        ))}
      </TabsList>
    </Primitive>
  )
}
