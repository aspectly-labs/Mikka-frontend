import { FileInput, FileInputTrigger } from '@ui-sdk/react/file-input'
import type { ReactNode } from 'react'
export function ImagePicker({
  disabled,
  select,
  reject,
  children,
}: {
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
      <FileInputTrigger aria-label="添加图片" title="添加图片" className="btn" data-variant="icon">
        {children}
      </FileInputTrigger>
    </FileInput>
  )
}
