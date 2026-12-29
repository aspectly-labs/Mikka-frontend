import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  Toast,
  ToastAction,
  ToastClose,
  ToastDescription,
  ToastRegion,
  ToastTitle,
  createToaster,
  toast as defaultToaster,
  type Toaster as ToastQueue,
} from '@ui-sdk/react/toast'

type ToastTone = 'default' | 'success' | 'error'

type ToastRequest = {
  id?: string
  title: string
  description?: string
  tone?: ToastTone
  duration?: number
  dismissible?: boolean
  actionLabel?: string
  onAction?: () => void | Promise<unknown>
}

const ToastContext = createContext<ToastQueue<ReactNode>>(defaultToaster)

export function ToastProvider({ duration = 5000, children }: { duration?: number; children: ReactNode }) {
  const [queue] = useState(() => createToaster({ duration }))
  useEffect(
    () => () => {
      queue.dismiss()
    },
    [queue],
  )
  return <ToastContext.Provider value={queue}>{children}</ToastContext.Provider>
}

export function useToast() {
  const queue = useContext(ToastContext)
  return useMemo(() => {
    const show = (request: ToastRequest | string) => {
      const options = typeof request === 'string' ? { title: request } : request
      const action =
        options.actionLabel && options.onAction
          ? { label: options.actionLabel, onAction: options.onAction }
          : undefined
      return queue({
        id: options.id,
        title: options.title,
        description: options.description,
        type: options.tone ?? 'default',
        duration: options.duration,
        dismissible: options.dismissible,
        action,
      })
    }
    return {
      notify: show,
      success: (title: string, options?: Omit<ToastRequest, 'title' | 'tone'>) =>
        show({ ...options, title, tone: 'success' }),
      error: (title: string, options?: Omit<ToastRequest, 'title' | 'tone'>) =>
        show({ ...options, title, tone: 'error' }),
      dismiss: (id?: string) => queue.dismiss(id),
    }
  }, [queue])
}

export function Toaster({
  side = 'bottom',
  align = 'center',
  maxVisible = 3,
  label = '通知',
  closeLabel = '关闭',
  shortcut = 'F6',
}: {
  side?: 'top' | 'bottom'
  align?: 'start' | 'center' | 'end'
  maxVisible?: number
  label?: string
  closeLabel?: string
  shortcut?: string | null
}) {
  const queue = useContext(ToastContext)
  return (
    <ToastRegion
      data-slot="toast-region"
      toaster={queue}
      side={side}
      align={align}
      maxVisible={maxVisible}
      shortcut={shortcut}
      aria-label={label}
      className="border-0 bg-transparent p-0 outline-none"
    >
      {(item) => (
        <Toast
          data-slot="toast"
          className="flex w-full items-center gap-2.5 rounded-xl border border-border bg-popover px-3.5 py-2.5 text-sm text-popover-foreground shadow-lg outline-none"
        >
          <span aria-hidden="true" data-slot="toast-dot" className="size-2 shrink-0 rounded-full" />
          <div data-slot="toast-body" className="flex min-w-0 flex-1 flex-col gap-0.5">
            <ToastTitle
              data-slot="toast-title"
              className="truncate text-sm font-medium text-popover-foreground"
            />
            {item.description !== undefined && (
              <ToastDescription
                data-slot="toast-description"
                className="truncate text-xs text-muted-foreground"
              />
            )}
          </div>
          {item.action && (
            <ToastAction
              data-slot="toast-action"
              className="inline-flex min-h-7 shrink-0 cursor-pointer items-center justify-center rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground outline-none hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
            />
          )}
          {item.dismissible !== false && (
            <ToastClose
              data-slot="toast-close"
              aria-label={closeLabel}
              className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-base text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:size-11"
            >
              ×
            </ToastClose>
          )}
        </Toast>
      )}
    </ToastRegion>
  )
}
