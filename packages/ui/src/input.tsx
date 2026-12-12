import type { ComponentProps } from 'react'
import { Input as Field } from '@ui-sdk/react/input'
export function Input({
  type = 'text',
  value,
  ...props
}: Pick<
  ComponentProps<typeof Field>,
  | 'type'
  | 'name'
  | 'pattern'
  | 'autoComplete'
  | 'required'
  | 'maxLength'
  | 'minLength'
  | 'value'
  | 'onChange'
  | 'placeholder'
  | 'aria-label'
  | 'disabled'
>) {
  return (
    <Field
      {...props}
      type={type}
      value={value === undefined ? undefined : String(value)}
      className="dark:bg-input/30 border-input focus-visible:border-ring focus-visible:ring-ring aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 disabled:bg-input/50 dark:disabled:bg-input/80 h-9 rounded-lg border bg-transparent px-2.5 py-1 text-base transition-colors file:h-6 file:text-sm file:font-medium focus-visible:ring-3 aria-invalid:ring-3 md:text-sm w-full min-w-0 outline-none file:inline-flex file:border-0 file:bg-transparent file:text-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50"
    />
  )
}
