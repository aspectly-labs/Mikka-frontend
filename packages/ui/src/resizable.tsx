import {
  Resizable,
  ResizablePanel,
  ResizableHandle,
  createResizableController,
} from '@ui-sdk/react/resizable'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

export function SplitView({
  children,
  detail,
  navigation,
  storageKey,
  primary,
}: {
  children: ReactNode
  detail?: ReactNode
  navigation?: ReactNode
  storageKey: string
  primary: 'workspace' | 'conversation'
}) {
  const [controller] = useState(createResizableController)
  // Navigation follows a pixel width through viewport changes. Conversation splits use percentages.
  const root = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [pixels, setPixels] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(storageKey))
      if (saved >= 224 && saved <= 330) return saved
    } catch {
      // boundary-fallback: browser localStorage can throw when storage is disabled or blocked
    }
    return 240
  })
  const showNav = !!navigation
  useLayoutEffect(() => {
    if (!showNav) return
    const element = root.current!
    const measure = () => setWidth(element.clientWidth - 1)
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    measure()
    return () => observer.disconnect()
  }, [showNav])
  const percent = showNav && width > 0 ? 100 / width : 0
  const handle = (
    <ResizableHandle
      className="relative z-10 flex w-px shrink-0 items-center justify-center bg-border ring-offset-background after:absolute after:inset-s-1/2 after:inset-y-0 after:w-2 after:-translate-x-1/2 focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-1 hover:bg-ring"
      aria-label={navigation ? '调整导航宽度' : '调整详情宽度'}
      onDoubleClick={() => controller.resize(0, navigation ? '240px' : 50)}
    />
  )
  return (
    <Resizable
      ref={root}
      className="h-full w-full"
      controller={controller}
      step={percent ? 8 * percent : 2}
      largeStep={percent ? 32 * percent : 10}
      autoSaveId={detail ? storageKey : undefined}
      layout={percent ? [pixels * percent, 100 - pixels * percent] : undefined}
      onLayoutChange={([size], event) => {
        if (percent && event.reason !== 'resize') setPixels(size / percent)
      }}
      onLayoutCommit={([size]) => {
        if (!percent) return
        try {
          localStorage.setItem(storageKey, String(Math.round(size / percent)))
        } catch {
          // boundary-fallback: browser localStorage can throw on quota exceeded or blocked storage
        }
      }}
    >
      {navigation && (
        <ResizablePanel id="navigation" defaultSize="240px" minSize="224px" maxSize="330px">
          {navigation}
        </ResizablePanel>
      )}
      {navigation && handle}
      <ResizablePanel id={primary} minSize={detail ? '208px' : 0}>
        {children}
      </ResizablePanel>
      {detail && handle}
      {detail && (
        <ResizablePanel id="resources" defaultSize={38} minSize="208px">
          {detail}
        </ResizablePanel>
      )}
    </Resizable>
  )
}
