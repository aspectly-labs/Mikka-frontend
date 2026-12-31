import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { McpAppDescriptor, McpAppInboundMessage } from '@mikka/client'
import { getGenUiRuntime } from './genuiRuntime'
import {
  PREVIEW_MAX_BYTES,
  buildPreviewSrcDoc,
  canRunInteractiveSandbox,
  measureUtf8Bytes,
  readHostThemeTokens,
  type PreviewThemeSnapshot,
} from './richPreviewDocument'

type HeightBucket = 'sm' | 'md' | 'lg' | 'xl'
type HandshakePhase = 'booting' | 'initialized' | 'ready'

function toHeightBucket(height: number): HeightBucket {
  if (height <= 220) return 'sm'
  if (height <= 360) return 'md'
  if (height <= 540) return 'lg'
  return 'xl'
}

export function isSafeMcpOpenLinkUrl(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed) return false
  const parsed = URL.parse(trimmed)
  return Boolean(parsed && parsed.protocol === 'https:' && !parsed.username && !parsed.password)
}

function hasActiveUserGesture(): boolean {
  const activation = (navigator as Navigator & { userActivation?: { isActive?: boolean } }).userActivation
  return activation ? Boolean(activation.isActive) : true
}

type OriginConstructor = {
  new (): { isSameOrigin: (other: unknown) => boolean }
  from: (candidate: unknown) => { isSameOrigin: (other: unknown) => boolean }
}

function getOriginApi(): OriginConstructor | null {
  const candidate = (globalThis as { Origin?: OriginConstructor }).Origin
  return typeof candidate === 'function' && typeof candidate.from === 'function' ? candidate : null
}

function extractEventOrigin(originApi: OriginConstructor, event: MessageEvent) {
  try {
    return originApi.from(event)
  } catch {
    // boundary-fallback: synthetic MessageEvent in test harnesses lacks internal browser origin
    return null
  }
}

export type McpAppSandboxHostProps = {
  app: McpAppDescriptor
  title?: string
  allowInteractive?: boolean
  sandboxProxyOrigin?: string
  onToolsCall?: (params: unknown) => Promise<unknown>
  onUiMessage?: (params: unknown) => Promise<unknown>
  onUpdateModelContext?: (params: unknown) => Promise<unknown>
  fallbackText?: string
}

function McpFrameContainer({ bucket, children }: { bucket: HeightBucket; children: React.ReactNode }) {
  if (bucket === 'sm') {
    return (
      <div className="h-48 w-full max-w-full overflow-hidden rounded-lg border bg-background">{children}</div>
    )
  }
  if (bucket === 'lg') {
    return (
      <div className="h-120 w-full max-w-full overflow-hidden rounded-lg border bg-background">
        {children}
      </div>
    )
  }
  if (bucket === 'xl') {
    return (
      <div className="h-160 w-full max-w-full overflow-hidden rounded-lg border bg-background">
        {children}
      </div>
    )
  }
  return (
    <div className="h-72 w-full max-w-full overflow-hidden rounded-lg border bg-background">{children}</div>
  )
}

type McpBridgeState = {
  handlers: Pick<McpAppSandboxHostProps, 'onToolsCall' | 'onUiMessage' | 'onUpdateModelContext'>
  theme: PreviewThemeSnapshot
  locale: string
  toolInput?: Record<string, unknown>
  toolResult?: unknown
  onReady: (next: boolean) => void
  onTimeout: () => void
  onHeightChange: (bucket: HeightBucket) => void
}

type McpLastPushed = {
  toolInput?: Record<string, unknown>
  toolResult?: unknown
  theme?: PreviewThemeSnapshot
  locale?: string
}

function handleMcpRequest({
  msg,
  phaseRef,
  postToView,
  bridgeRef,
  linkTimestamps,
  lastPushedRef,
}: {
  msg: Extract<McpAppInboundMessage, { kind: 'request' | 'unknown_request' }>
  phaseRef: { current: HandshakePhase }
  postToView: (payload: unknown) => void
  bridgeRef: { current: McpBridgeState }
  linkTimestamps: number[]
  lastPushedRef: { current: McpLastPushed }
}) {
  const rt = getGenUiRuntime()
  if (msg.kind === 'unknown_request') {
    postToView(rt.createJsonRpcError(msg.id, rt.MCP_RPC_METHOD_NOT_FOUND, 'Method not found'))
    return
  }
  const st = bridgeRef.current
  if (msg.method === 'ui/initialize') {
    if (phaseRef.current !== 'booting') {
      postToView(rt.createJsonRpcError(msg.id, rt.MCP_RPC_INVALID_REQUEST, 'Already initialized'))
      return
    }
    phaseRef.current = 'initialized'
    lastPushedRef.current.theme = st.theme
    lastPushedRef.current.locale = st.locale
    postToView(
      rt.createInitializeResult(
        msg.id,
        {
          theme: st.theme.theme,
          locale: st.locale,
          displayMode: 'inline',
          containerDimensions: { maxHeight: rt.MCP_APP_MAX_HEIGHT },
          styles: { variables: st.theme.variables },
        },
        {
          toolsCall: Boolean(st.handlers.onToolsCall),
          uiMessage: Boolean(st.handlers.onUiMessage),
          updateModelContext: Boolean(st.handlers.onUpdateModelContext),
        },
      ),
    )
    return
  }
  if (phaseRef.current !== 'ready') {
    postToView(rt.createJsonRpcError(msg.id, rt.MCP_RPC_INVALID_REQUEST, 'Handshake incomplete'))
    return
  }
  if (msg.method === 'ui/open-link') {
    const now = Date.now()
    while (linkTimestamps.length && now - linkTimestamps[0] > 10_000) linkTimestamps.shift()
    if (!isSafeMcpOpenLinkUrl(msg.url) || !hasActiveUserGesture() || linkTimestamps.length >= 3) {
      postToView(rt.createJsonRpcError(msg.id, rt.MCP_RPC_INVALID_PARAMS, 'Link blocked'))
      return
    }
    linkTimestamps.push(now)
    window.open(msg.url, '_blank', 'noopener,noreferrer')
    postToView(rt.createJsonRpcResult(msg.id, { ok: true }))
    return
  }

  const fn =
    msg.method === 'tools/call'
      ? st.handlers.onToolsCall
      : msg.method === 'ui/message'
        ? st.handlers.onUiMessage
        : st.handlers.onUpdateModelContext
  if (!fn) {
    postToView(rt.createJsonRpcError(msg.id, rt.MCP_RPC_METHOD_NOT_FOUND, 'Method not found'))
    return
  }
  void fn(msg.params).then(
    (result) => postToView(rt.createJsonRpcResult(msg.id, result)),
    () => postToView(rt.createJsonRpcError(msg.id, rt.MCP_RPC_INVALID_REQUEST, 'Request failed')),
  )
}

function useMcpAppBridge({
  canMount,
  resourceUri,
  srcDoc,
  effectiveProxy,
  iframeRef,
  bridgeRef,
  linkTimestampsRef,
  lastPushedRef,
}: {
  canMount: boolean
  resourceUri: string
  srcDoc: string
  effectiveProxy?: string
  iframeRef: { current: HTMLIFrameElement | null }
  bridgeRef: { current: McpBridgeState }
  linkTimestampsRef: { current: number[] }
  lastPushedRef: { current: McpLastPushed }
}) {
  useEffect(() => {
    if (!canMount) return
    const rt = getGenUiRuntime()
    lastPushedRef.current = {}
    bridgeRef.current.onReady(false)
    const phaseRef: { current: HandshakePhase } = { current: 'booting' }
    const originApi = getOriginApi()
    let pinnedOrigin = originApi ? new originApi() : null
    let isPinned = false
    const expectedOrigin = effectiveProxy ?? 'null'
    const postToView = (payload: unknown) => {
      iframeRef.current?.contentWindow?.postMessage(payload, effectiveProxy ?? '*')
    }
    const initTimer = setTimeout(() => bridgeRef.current.onTimeout(), rt.MCP_APP_INIT_TIMEOUT_MS)

    const verifyOrigin = (event: MessageEvent, isInit: boolean): boolean => {
      if (event.origin !== expectedOrigin) return false
      if (!originApi) return true
      const senderOrigin = extractEventOrigin(originApi, event)
      if (!senderOrigin) return true
      if (!isPinned && isInit) {
        pinnedOrigin = senderOrigin
        isPinned = true
      }
      return isPinned && senderOrigin.isSameOrigin(pinnedOrigin)
    }

    const onMessage = (event: MessageEvent) => {
      const expected = iframeRef.current?.contentWindow
      if (!expected || event.source !== expected) return
      const msg = rt.parseMcpAppInboundMessage(event.data)
      if (!msg || !verifyOrigin(event, msg.kind === 'request' && msg.method === 'ui/initialize')) return

      if (msg.kind === 'unknown_notification') return
      if (msg.kind === 'notification') {
        if (msg.method === 'ui/notifications/initialized') {
          if (phaseRef.current !== 'initialized') return
          phaseRef.current = 'ready'
          clearTimeout(initTimer)
          bridgeRef.current.onReady(true)
        } else if (phaseRef.current === 'ready') {
          bridgeRef.current.onHeightChange(toHeightBucket(msg.height))
        }
        return
      }
      handleMcpRequest({
        msg,
        phaseRef,
        postToView,
        bridgeRef,
        linkTimestamps: linkTimestampsRef.current,
        lastPushedRef,
      })
    }

    window.addEventListener('message', onMessage)
    return () => {
      clearTimeout(initTimer)
      postToView(rt.createHostNotification('ui/resource-teardown'))
      window.removeEventListener('message', onMessage)
    }
  }, [canMount, resourceUri, srcDoc, effectiveProxy, iframeRef, bridgeRef, linkTimestampsRef, lastPushedRef])
}

function useMcpAppSync({
  ready,
  iframeRef,
  effectiveProxy,
  toolInput,
  toolResult,
  themeSnapshot,
  language,
  lastPushedRef,
}: {
  ready: boolean
  iframeRef: { current: HTMLIFrameElement | null }
  effectiveProxy?: string
  toolInput?: Record<string, unknown>
  toolResult?: unknown
  themeSnapshot: PreviewThemeSnapshot
  language: string
  lastPushedRef: { current: McpLastPushed }
}) {
  useEffect(() => {
    if (!ready || !iframeRef.current?.contentWindow) return
    const rt = getGenUiRuntime()
    const target = effectiveProxy ?? '*'
    if (toolInput && toolInput !== lastPushedRef.current.toolInput) {
      lastPushedRef.current.toolInput = toolInput
      iframeRef.current.contentWindow.postMessage(
        rt.createHostNotification('ui/notifications/tool-input', toolInput),
        target,
      )
    }
    if (toolResult !== undefined && toolResult !== lastPushedRef.current.toolResult) {
      lastPushedRef.current.toolResult = toolResult
      iframeRef.current.contentWindow.postMessage(
        rt.createHostNotification('ui/notifications/tool-result', { result: toolResult }),
        target,
      )
    }
  }, [ready, iframeRef, toolInput, toolResult, effectiveProxy, lastPushedRef])

  useEffect(() => {
    if (!ready || !iframeRef.current?.contentWindow) return
    if (lastPushedRef.current.theme === themeSnapshot && lastPushedRef.current.locale === language) return
    lastPushedRef.current.theme = themeSnapshot
    lastPushedRef.current.locale = language
    const rt = getGenUiRuntime()
    iframeRef.current.contentWindow.postMessage(
      rt.createHostNotification('ui/notifications/host-context-changed', {
        theme: themeSnapshot.theme,
        locale: language,
        displayMode: 'inline',
        containerDimensions: { maxHeight: rt.MCP_APP_MAX_HEIGHT },
        styles: { variables: themeSnapshot.variables },
      }),
      effectiveProxy ?? '*',
    )
  }, [ready, iframeRef, themeSnapshot, language, effectiveProxy, lastPushedRef])
}

export function McpAppSandboxHost({
  app,
  title,
  allowInteractive = true,
  sandboxProxyOrigin,
  onToolsCall,
  onUiMessage,
  onUpdateModelContext,
  fallbackText,
}: McpAppSandboxHostProps) {
  const { t, i18n } = useTranslation('threads')
  const [themeSnapshot, setThemeSnapshot] = useState<PreviewThemeSnapshot>(() => readHostThemeTokens())
  const [bucket, setBucket] = useState<HeightBucket>('md')
  const [ready, setReady] = useState(false)
  const [timedOut, setTimedOut] = useState(false)
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const nextBridge: McpBridgeState = {
    handlers: { onToolsCall, onUiMessage, onUpdateModelContext },
    theme: themeSnapshot,
    locale: i18n.language,
    toolInput: app.toolInput,
    toolResult: app.toolResult,
    onReady: setReady,
    onTimeout: () => setTimedOut(true),
    onHeightChange: setBucket,
  }
  const bridgeRef = useRef(nextBridge)
  bridgeRef.current = nextBridge
  const linkTimestampsRef = useRef<number[]>([])
  const initialThemeRef = useRef(themeSnapshot)
  const lastPushedRef = useRef<McpLastPushed>({})

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return
    const observer = new MutationObserver(() => setThemeSnapshot(readHostThemeTokens(document)))
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-chat-font'],
    })
    return () => observer.disconnect()
  }, [])

  const effectiveProxy = useMemo(() => {
    if (!sandboxProxyOrigin) return undefined
    const normalized = sandboxProxyOrigin.trim().replace(/\/+$/, '')
    return getGenUiRuntime().isSafeHttpsOrigin(normalized) ? normalized : undefined
  }, [sandboxProxyOrigin])
  const htmlFits = Boolean(app.html && measureUtf8Bytes(app.html) <= PREVIEW_MAX_BYTES)
  const canMount = Boolean(
    (effectiveProxy || htmlFits) && allowInteractive && canRunInteractiveSandbox() && !timedOut,
  )

  const srcDoc = useMemo(() => {
    if (!htmlFits || !app.html || effectiveProxy) return ''
    return buildPreviewSrcDoc(app.html, {
      interactive: true,
      theme: initialThemeRef.current.theme,
      variables: initialThemeRef.current.variables,
      cspOverride: getGenUiRuntime().buildMcpAppCsp(app.csp),
    })
  }, [htmlFits, app.html, app.csp, effectiveProxy])

  useMcpAppBridge({
    canMount,
    resourceUri: app.resourceUri,
    srcDoc,
    effectiveProxy,
    iframeRef,
    bridgeRef,
    linkTimestampsRef,
    lastPushedRef,
  })

  useMcpAppSync({
    ready,
    iframeRef,
    effectiveProxy,
    toolInput: app.toolInput,
    toolResult: app.toolResult,
    themeSnapshot,
    language: i18n.language,
    lastPushedRef,
  })

  if (!canMount) {
    return (
      <div
        data-slot="mcp-app-fallback"
        className="flex min-w-0 flex-col gap-1 rounded-lg border bg-muted/35 p-3 text-xs text-muted-foreground"
      >
        <span className="font-mono text-foreground">{app.resourceUri}</span>
        {timedOut && <span role="status">{t('Failed', { ns: 'shell' })}</span>}
        {fallbackText && <p className="text-foreground wrap-anywhere">{fallbackText}</p>}
      </div>
    )
  }

  return (
    <div data-slot="mcp-app-host" data-ready={ready ? 'true' : 'false'} className="min-w-0 max-w-full">
      <McpFrameContainer bucket={bucket}>
        <iframe
          ref={iframeRef}
          data-slot="mcp-app-frame"
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          title={title || 'MCP'}
          src={effectiveProxy || undefined}
          srcDoc={effectiveProxy ? undefined : srcDoc}
          className="block h-full w-full"
        />
      </McpFrameContainer>
    </div>
  )
}
