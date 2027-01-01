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
  resizeLabel,
}: {
  children: ReactNode
  detail?: ReactNode
  navigation?: ReactNode
  storageKey: string
  resizeLabel: string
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
  const workspaceLayout = showNav ? [pixels * percent, 100 - pixels * percent] : [100]
  const handle = (
    <ResizableHandle
      data-navigation={navigation ? true : undefined}
      className="split-handle relative z-10 flex w-px shrink-0 justify-center bg-border hover:bg-ring"
      aria-label={resizeLabel}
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
      layout={primary === 'workspace' ? workspaceLayout : undefined}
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
