// Copyright 2023 Vercel, Inc. Apache-2.0.
// Adapted from https://github.com/vercel/ai-elements/blob/main/packages/elements/src/prompt-input.tsx
// This build uses controlled drafts, the shared input group and a single
// validated image. Only a server receipt clears the draft and attachment.
import { type ReactNode, type FormEvent, useCallback } from 'react'
import type { ChatStatus, FileUIPart } from '@mikka/client'
import { Button } from '@mikka/ui'
import { ArrowUp, Square } from 'lucide-react'

export type PromptInputMessage = { text: string; files: FileUIPart[] }

export function PromptInput({
  children,
  files,
  onSubmit,
}: {
  children: ReactNode
  files: FileUIPart[]
  onSubmit: (message: PromptInputMessage) => void
}) {
  const handleSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      const formData = new FormData(event.currentTarget)
      const text = formData.get('message')
      if (typeof text === 'string') onSubmit({ text, files })
    },
    [files, onSubmit],
  )
  return (
    <form className="w-full" onSubmit={handleSubmit} data-slot="prompt-input">
      <div
        data-slot="input-group"
        className="rounded-2xl border border-input bg-card p-2 shadow-sm focus-within:border-ring focus-within:ring-1 focus-within:ring-ring"
      >
        {children}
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
