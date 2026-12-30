import type { ComponentProps } from 'react'
import { Button as Primitive } from '@ui-sdk/react/button'

type ButtonProps = Pick<
  ComponentProps<typeof Primitive>,
  | 'children'
  | 'type'
  | 'disabled'
  | 'onClick'
  | 'aria-pressed'
  | 'aria-expanded'
  | 'aria-label'
  | 'aria-current'
  | 'aria-keyshortcuts'
  | 'title'
  | 'onKeyDown'
  | 'ref'
> & {
  variant?: 'primary' | 'icon' | 'ghost' | 'outline' | 'destructive' | 'send' | 'row'
}

export function Button({ variant = 'ghost', type = 'button', ...props }: ButtonProps) {
  return (
    <Primitive
      type={type}
      {...props}
      data-slot="button"
      data-variant={variant}
      className="btn group/button relative inline-flex select-none items-center bg-clip-padding whitespace-nowrap outline-none aria-invalid:ring-3 [&_svg]:pointer-events-none [&_svg]:shrink-0 pointer-coarse:min-h-11"
    />
  )
}
