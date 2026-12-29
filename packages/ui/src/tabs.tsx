import type { ReactNode } from 'react'
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from '@ui-sdk/react/tabs'

export function SectionTabs({
  value,
  onValueChange,
  label,
  items,
  activation,
}: {
  value: string
  onValueChange: (next: string) => void
  label: string
  items: { value: string; label: string; badge?: number; content: ReactNode }[]
  activation?: 'automatic' | 'manual'
}) {
  return (
    <Tabs
      data-slot="tabs"
      value={value}
      activation={activation}
      onValueChange={(next) => {
        if (next) onValueChange(next)
      }}
      className="flex min-w-0 flex-col gap-3"
    >
      <TabsList
        data-slot="tabs-list"
        aria-label={label}
        className="relative flex min-w-0 items-center gap-1 overflow-x-auto border-b border-border"
      >
        {items.map((item) => (
          <TabsTab
            key={item.value}
            value={item.value}
            data-slot="tabs-tab"
            className="relative inline-flex min-h-9 shrink-0 items-center gap-1.5 px-2.5 text-xs font-medium text-muted-foreground whitespace-nowrap cursor-pointer outline-none transition-colors duration-150 hover:text-foreground data-selected:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
          >
            <span>{item.label}</span>
            {typeof item.badge === 'number' && item.badge > 0 && (
              <span
                data-slot="tabs-badge"
                className="rounded-full bg-muted px-1.5 text-xs tabular-nums text-secondary-foreground"
              >
                {item.badge}
              </span>
            )}
          </TabsTab>
        ))}
        <TabsIndicator
          data-slot="tabs-indicator"
          className="pointer-events-none rounded-full bg-foreground transition-transform duration-200 ease-out motion-reduce:transition-none"
        />
      </TabsList>
      {items.map((item) => (
        <TabsPanel
          key={item.value}
          value={item.value}
          data-slot="tabs-panel"
          className="flex min-w-0 flex-col gap-3 outline-none"
        >
          {item.content}
        </TabsPanel>
      ))}
    </Tabs>
  )
}
