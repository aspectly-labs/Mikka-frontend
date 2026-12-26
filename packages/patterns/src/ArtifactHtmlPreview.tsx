import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { artifactWindowLink, connectedAssets, isDesktop } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Download, ExternalLink } from 'lucide-react'
import { safeArtifactFrameUrl } from './artifactHelpers'
import { Notice } from './controls'

type Assets = NonNullable<ReturnType<typeof connectedAssets>>
type Action = 'download' | 'frame'

function ConnectedAction({ assets, path, kind }: { assets: Assets; path: string; kind: Action }) {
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
        {actionLabel(kind)}
      </Button>
      <Notice error={error} />
    </>
  )
}

function actionLabel(kind: Action) {
  return kind === 'download' ? (
    <>
      <Download aria-hidden="true" />
      下载
    </>
  ) : (
    <>
      <ExternalLink aria-hidden="true" />
      新窗口打开
    </>
  )
}

export function artifactAction(path: string, kind: Action, assets: Assets | null | undefined) {
  if (assets) return <ConnectedAction assets={assets} path={path} kind={kind} />
  return (
    <a
      href={path}
      download={kind === 'download' || undefined}
      target={kind === 'frame' ? '_blank' : undefined}
      rel={kind === 'frame' ? 'noopener noreferrer' : undefined}
      data-slot="button"
      data-variant="outline"
      className="btn text-sm text-foreground"
    >
      {actionLabel(kind)}
    </a>
  )
}

function ConnectedFrame({ assets, path, title }: { assets: Assets; path: string; title: string }) {
  const frame = useQuery({
    queryKey: ['artifact-frame', assets.version, path],
    queryFn: ({ signal }) => assets.read(path, signal),
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
  })
  if (!frame.isSuccess) return <Notice error={frame.error} />
  return artifactFrame(title, { srcDoc: frame.data })
}

function artifactFrame(title: string, source: { src: string } | { srcDoc: string }, standalone = false) {
  const frame = (
    <iframe
      data-slot="artifact-html-frame"
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      className="block h-full w-full"
      title={title}
      src={'src' in source ? source.src : undefined}
      srcDoc={'srcDoc' in source ? source.srcDoc : undefined}
    />
  )
  return standalone ? (
    <main className="h-dvh bg-background">{frame}</main>
  ) : (
    <div className="h-120 overflow-hidden rounded-lg border bg-background">{frame}</div>
  )
}

export function ArtifactWindow({ artifactId, version }: { artifactId: string; version: string }) {
  const path =
    isDesktop() &&
    document.documentElement.dataset.desktopWindow === 'artifact' &&
    String(Number(version)) === version &&
    safeArtifactFrameUrl(artifactId, Number(version))
  return path ? artifactFrame('HTML 产物预览', { src: path }, true) : <p role="alert">无法打开预览</p>
}

export function ArtifactHtmlPreview({
  title,
  frameUrl,
  downloadUrl,
  shared = false,
}: {
  title: string
  shared?: boolean
  frameUrl: string | null
  downloadUrl: string | null
}) {
  if (!frameUrl) {
    return (
      <p role="alert" className="rounded-lg border bg-card p-3 text-xs text-destructive">
        无法生成安全的预览地址，请刷新后重试
      </p>
    )
  }
  const external = artifactWindowLink(frameUrl, shared)
  const assets = shared ? null : connectedAssets()
  const label = title || 'HTML 产物预览'
  return (
    <div data-slot="artifact-html-preview" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {external && artifactAction(external, 'frame', assets)}
        {downloadUrl && artifactAction(downloadUrl, 'download', assets)}
      </div>
      {assets ? (
        <ConnectedFrame assets={assets} title={label} path={frameUrl} />
      ) : (
        artifactFrame(label, { src: frameUrl })
      )}
    </div>
  )
}
