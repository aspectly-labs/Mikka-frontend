// Copyright 2023 Vercel, Inc. Apache-2.0.
// Adapted from https://github.com/vercel/ai-elements/blob/main/packages/elements/src/prompt-input.tsx
// This build uses controlled drafts, the shared input group and validated
// attachments. Only a server receipt clears the draft and attachments.
import { type ReactNode, type FormEvent, type DragEvent, useCallback, useRef, useState } from 'react'
import type { ChatStatus, FileUIPart } from '@mikka/client'
import { Button } from '@mikka/ui'
import { ArrowUp, Square, Upload } from 'lucide-react'

export type PromptInputMessage = { text: string; files: FileUIPart[] }

function hasDraggedFiles(event: DragEvent<HTMLDivElement>): boolean {
  const types = event.dataTransfer?.types
  if (!types) return false
  return Array.from(types).includes('Files')
}

export function PromptInput({
  children,
  files,
  onSubmit,
  onDropFiles,
  dropLabel,
}: {
  children: ReactNode
  files: FileUIPart[]
  onSubmit: (message: PromptInputMessage) => void
  onDropFiles?: (files: File[]) => void
  dropLabel?: string
}) {
  const dragDepth = useRef(0)
  const [dragging, setDragging] = useState(false)
  const handleSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      const formData = new FormData(event.currentTarget)
      const text = formData.get('message')
      if (typeof text === 'string') onSubmit({ text, files })
    },
    [files, onSubmit],
  )
  const handleDragEnter = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      if (!onDropFiles || !hasDraggedFiles(event)) return
      event.preventDefault()
      dragDepth.current += 1
      setDragging(true)
    },
    [onDropFiles],
  )
  const handleDragOver = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      if (!onDropFiles || !hasDraggedFiles(event)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
    },
    [onDropFiles],
  )
  const handleDragLeave = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      if (!onDropFiles) return
      event.preventDefault()
      dragDepth.current = Math.max(0, dragDepth.current - 1)
      if (dragDepth.current === 0) setDragging(false)
    },
    [onDropFiles],
  )
  const handleDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      if (!onDropFiles) return
      event.preventDefault()
      dragDepth.current = 0
      setDragging(false)
      const dropped = Array.from(event.dataTransfer?.files ?? [])
      if (dropped.length) onDropFiles(dropped)
    },
    [onDropFiles],
  )
  return (
    <form className="w-full" onSubmit={handleSubmit} data-slot="prompt-input">
      <div
        data-slot="input-group"
        data-dragging={dragging ? 'true' : undefined}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className="relative rounded-2xl border border-input bg-card p-2 shadow-sm motion-safe:transition-shadow focus-within:border-ring focus-within:ring-1 focus-within:ring-ring"
      >
        {children}
        {dragging && dropLabel && (
          <div
            data-slot="composer-drop-overlay"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-2 rounded-2xl bg-card/90 text-xs font-medium text-foreground"
          >
            <Upload aria-hidden="true" />
            <span>{dropLabel}</span>
          </div>
        )}
      </div>
    </form>
  )
}

export function PromptInputBody({ children }: { children: ReactNode }) {
  return (
    <div data-slot="prompt-input-body" className="contents">
      {children}
    </div>
  )
}

export function PromptInputFooter({ children }: { children: ReactNode }) {
  return (
    <div
      data-slot="prompt-input-footer"
      data-align="block-end"
      className="flex flex-wrap items-center justify-between gap-1 pt-1"
    >
      {children}
    </div>
  )
}

export function PromptInputTools({ children }: { children: ReactNode }) {
  return (
    <div data-slot="prompt-input-tools" className="flex min-w-0 flex-wrap items-center gap-1">
      {children}
    </div>
  )
}

export function PromptInputSubmit({
  status,
  onStop,
  label,
  shortcut,
  disabled,
  children,
}: {
  status: ChatStatus
  onStop?: () => void
  label: string
  shortcut?: string
  disabled?: boolean
  children?: ReactNode
}) {
  const isGenerating = status === 'submitted' || status === 'streaming'
  const handleClick = useCallback(
    (event: React.MouseEvent<HTMLElement>) => {
      if (isGenerating && onStop) {
        event.preventDefault()
        onStop()
      }
    },
    [isGenerating, onStop],
  )
  return (
    <Button
      aria-label={label}
      aria-keyshortcuts={shortcut}
      type={isGenerating && onStop ? 'button' : 'submit'}
      variant={children ? 'outline' : 'send'}
      disabled={disabled}
      onClick={handleClick}
    >
      {isGenerating ? <Square aria-hidden="true" /> : <ArrowUp aria-hidden="true" />}
      {children}
    </Button>
  )
}
