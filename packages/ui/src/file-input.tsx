import { FileInput, FileInputTrigger } from '@ui-sdk/react/file-input'
import type { ReactNode } from 'react'
export function ImagePicker({
  label,
  disabled,
  select,
  reject,
  children,
}: {
  label: string
  disabled?: boolean
  select: (file: File) => void
  reject: () => void
  children: ReactNode
}) {
  return (
    <FileInput
      className="group/file-upload relative flex flex-col gap-3"
      maxFiles={1}
      multiple={false}
      value={[]}
      accept="image/jpeg,image/webp,image/png"
      maxSize={1048576}
      disabled={disabled}
      onReject={reject}
      onValueChange={(files, details) => {
        if (!details.rejected.length && files[0]) select(files[0])
      }}
    >
      <FileInputTrigger aria-label={label} title={label} className="btn" data-variant="icon">
        {children}
      </FileInputTrigger>
    </FileInput>
  )
}
