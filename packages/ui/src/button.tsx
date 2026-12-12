import type { ComponentProps } from 'react'
import { Button as Primitive } from '@ui-sdk/react/button'

type ButtonProps = Pick<
  ComponentProps<typeof Primitive>,
  | 'children'
  | 'type'
  | 'disabled'
  | 'onClick'
  | 'aria-pressed'
  | 'aria-label'
  | 'aria-current'
  | 'title'
  | 'onKeyDown'
  | 'ref'
> & { variant?: 'primary' | 'icon' | 'ghost' | 'outline' | 'send' | 'row' }

export function Button({ variant = 'ghost', type = 'button', ...props }: ButtonProps) {
  return (
    <Primitive
      type={type}
      {...props}
      data-slot="button"
      data-variant={variant}
      className="btn focus-visible:border-ring focus-visible:ring-ring rounded-lg border border-transparent bg-clip-padding text-sm font-medium focus-visible:ring-3 aria-invalid:ring-3 group/button relative inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap outline-none transition-transform disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 data-disabled:pointer-events-none data-disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 pointer-coarse:min-h-11"
    />
  )
}
