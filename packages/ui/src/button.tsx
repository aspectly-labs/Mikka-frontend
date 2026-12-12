import type { ComponentProps } from 'react'
import { Button as Primitive } from '@ui-sdk/react/button'

// Nova default button presentation adapted from shadcnio/ui. UI SDK owns all behavior.
type ButtonProps = Pick<
  ComponentProps<typeof Primitive>,
  'children' | 'type' | 'disabled' | 'onClick' | 'aria-pressed' | 'aria-label'
>

export function Button({
  children,
  type = 'button',
  disabled,
  onClick,
  'aria-pressed': pressed,
  'aria-label': label,
}: ButtonProps) {
  return (
    <Primitive
      type={type}
      aria-pressed={pressed}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-transparent bg-primary px-2.5 text-sm font-medium whitespace-nowrap text-primary-foreground outline-none select-none hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 pointer-coarse:min-h-11"
    >
      {children}
    </Primitive>
  )
}
