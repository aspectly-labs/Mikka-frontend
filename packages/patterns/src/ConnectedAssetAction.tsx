import { useState, type ReactNode } from 'react'
import type { connectedAssets } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Notice } from './controls'

export function ConnectedAssetAction({
  assets,
  path,
  kind,
  children,
}: {
  assets: NonNullable<ReturnType<typeof connectedAssets>>
  path: string
  kind: 'download' | 'frame'
  children: ReactNode
}) {
  const [error, setError] = useState<unknown>()
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setError(null)
          void assets.open(path, kind).catch(setError)
        }}
      >
        {children}
      </Button>
      <Notice error={error} />
    </>
  )
}
