import { useState, type ComponentProps } from 'react'
import { Input as Field } from '@ui-sdk/react/input'

export function Input({
  type = 'text',
  variant = 'default',
  value,
  onChange,
  ...props
}: Pick<
  ComponentProps<typeof Field>,
  | 'id'
  | 'type'
  | 'accept'
  | 'name'
  | 'pattern'
  | 'autoComplete'
  | 'autoFocus'
  | 'readOnly'
  | 'onFocus'
  | 'onKeyDown'
  | 'checked'
  | 'required'
  | 'maxLength'
  | 'minLength'
  | 'value'
  | 'onChange'
  | 'placeholder'
  | 'aria-label'
  | 'aria-keyshortcuts'
  | 'aria-describedby'
  | 'disabled'
> & { variant?: 'default' | 'title' | 'ghost' }) {
  const [dirty, setDirty] = useState(false)
  const [invalid, setInvalid] = useState(false)
  return (
    <Field
      {...props}
      data-slot="input"
      data-variant={variant === 'default' ? undefined : variant}
      type={type}
      value={value === undefined ? undefined : String(value)}
      aria-invalid={invalid ? 'true' : 'false'}
      onBlur={(event) => {
        if (dirty) setInvalid(!event.currentTarget.validity.valid)
      }}
      onInvalid={() => {
        setDirty(true)
        setInvalid(true)
      }}
      onChange={(event) => {
        if (!dirty) setDirty(true)
        if (invalid && event.currentTarget.validity.valid) setInvalid(false)
        onChange?.(event)
      }}
      className="dark:bg-input/30 border-input focus-visible:border-ring focus-visible:ring-ring aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 disabled:bg-input/50 dark:disabled:bg-input/80 h-9 rounded-lg border bg-transparent px-2.5 py-1 text-base focus-visible:ring-3 aria-invalid:ring-3 md:text-sm w-full min-w-0 outline-none placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50"
    />
  )
}
