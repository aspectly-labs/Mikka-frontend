import { Resizable, ResizablePanel, ResizableHandle } from '@ui-sdk/react/resizable'
import type { ReactNode } from 'react'
export function SplitView({ children, detail }: { children: ReactNode; detail?: ReactNode }) {
  return (
    <Resizable className="h-full">
      <ResizablePanel minSize={detail ? '340px' : '0px'}>{children}</ResizablePanel>
      {detail && (
        <ResizableHandle
          className="relative flex w-px items-center justify-center bg-border ring-offset-background after:absolute after:inset-s-1/2 after:inset-y-0 after:w-2 after:-translate-x-1/2 focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-1 hover:bg-ring"
          aria-label="调整详情宽度"
        />
      )}
      {detail && (
        <ResizablePanel defaultSize="288px" minSize="280px" maxSize="460px">
          {detail}
        </ResizablePanel>
      )}
    </Resizable>
  )
}
