import { isElectron } from '@mikka/client'

export const PREVIEW_MAX_BYTES = 262_144
export const INTERACTIVE_TIMEOUT_MS = 30_000
export const OFFSCREEN_STOP_MS = 1_000

export const STATIC_PREVIEW_CSP = [
  "default-src 'none'",
  "script-src 'none'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data:',
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "object-src 'none'",
  "media-src 'none'",
].join('; ')

export const INTERACTIVE_PREVIEW_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data:',
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "object-src 'none'",
  "media-src 'none'",
].join('; ')

export const BRIDGE_TOKEN_NAMES = [
  '--background',
  '--foreground',
  '--card',
  '--card-foreground',
  '--muted',
  '--muted-foreground',
  '--primary',
  '--primary-foreground',
  '--border',
  '--radius',
  '--status-working',
  '--status-attention',
  '--status-success',
  '--destructive',
  '--mikka-chat-font',
] as const

const FALLBACK_TOKENS: Record<'light' | 'dark', Record<string, string>> = {
  light: {
    '--background': 'oklch(1 0 0)',
    '--foreground': 'oklch(0.145 0 0)',
    '--card': 'oklch(1 0 0)',
    '--card-foreground': 'oklch(0.145 0 0)',
    '--muted': 'oklch(0.97 0 0)',
    '--muted-foreground': 'oklch(0.52 0 0)',
    '--primary': 'oklch(0.205 0 0)',
    '--primary-foreground': 'oklch(0.985 0 0)',
    '--border': 'oklch(0.922 0 0)',
    '--radius': '0.625rem',
    '--status-working': 'oklch(0.49 0.125 255)',
    '--status-attention': 'oklch(0.45 0.115 62)',
    '--status-success': 'oklch(0.45 0.1 152)',
    '--destructive': 'oklch(0.505 0.213 27.518)',
    '--mikka-chat-font': 'system-ui, sans-serif',
  },
  dark: {
    '--background': 'oklch(0.145 0 0)',
    '--foreground': 'oklch(0.985 0 0)',
    '--card': 'oklch(0.205 0 0)',
    '--card-foreground': 'oklch(0.985 0 0)',
    '--muted': 'oklch(0.269 0 0)',
    '--muted-foreground': 'oklch(0.708 0 0)',
    '--primary': 'oklch(0.922 0 0)',
    '--primary-foreground': 'oklch(0.205 0 0)',
    '--border': 'oklch(1 0 0 / 10%)',
    '--radius': '0.625rem',
    '--status-working': 'oklch(0.74 0.115 252)',
    '--status-attention': 'oklch(0.79 0.115 76)',
    '--status-success': 'oklch(0.78 0.105 152)',
    '--destructive': 'oklch(0.704 0.191 22.216)',
    '--mikka-chat-font': 'system-ui, sans-serif',
  },
}

const encoder = new TextEncoder()
const HTML_NS = 'http://www.w3.org/1999/xhtml'
const SAFE_ATTR_NAME_RE = /^[a-zA-Z_:][\w:.-]*$/
const UNSAFE_CSS_VALUE_RE = /[<>;{}\\]|<\/style|url\s*\(|expression\s*\(|@import/i
const DANGEROUS_HTTP_EQUIV = new Set([
  'refresh',
  'content-security-policy',
  'content-security-policy-report-only',
  'set-cookie',
])
const NON_DOM_STRIP_TAGS = new Set(['base', 'meta', 'head', 'html', 'body'])
const VOID_HTML_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
])

export const measureUtf8Bytes = (text: string): number => encoder.encode(text).byteLength
export const canRunInteractiveSandbox = (): boolean => !isElectron()

export type PreviewThemeSnapshot = {
  theme: 'light' | 'dark'
  variables: Record<string, string>
}

export function readHostThemeTokens(doc?: Document): PreviewThemeSnapshot {
  const targetDoc = doc ?? (typeof document !== 'undefined' ? document : undefined)
  const root = targetDoc?.documentElement
  const theme: 'light' | 'dark' = root?.classList.contains('dark') ? 'dark' : 'light'
  const variables: Record<string, string> = { ...FALLBACK_TOKENS[theme] }
  if (root && typeof getComputedStyle === 'function') {
    const style = getComputedStyle(root)
    for (const name of BRIDGE_TOKEN_NAMES) {
      const value = style.getPropertyValue(name).trim()
      if (value) variables[name] = value
    }
  }
  return { theme, variables }
}

function sanitizeTokenValue(value: string): string {
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 160 || UNSAFE_CSS_VALUE_RE.test(trimmed)) return ''
  return trimmed
}

export function buildTokenBridgeStyle(theme: 'light' | 'dark', variables?: Record<string, string>): string {
  const merged = { ...FALLBACK_TOKENS[theme], ...variables }
  const decls: string[] = [`color-scheme:${theme}`]
  for (const name of BRIDGE_TOKEN_NAMES) {
    const safe = sanitizeTokenValue(merged[name] ?? '')
    if (safe) decls.push(`${name}:${safe}`)
  }
  return (
    `:root{${decls.join(';')}}` +
    'html,body{margin:0;padding:12px;max-width:100%;overflow-x:auto;background:var(--background);color:var(--foreground);' +
    'font-family:var(--mikka-chat-font);line-height:1.5;box-sizing:border-box;}' +
    '*,*::before,*::after{box-sizing:inherit;}img,svg,canvas,video,table{max-width:100%;}'
  )
}

function stripDangerousNodesInDom(root: ParentNode) {
  for (const el of root.querySelectorAll('base, meta, template')) {
    const tag = el.tagName.toLowerCase()
    if (tag === 'template') {
      stripDangerousNodesInDom((el as HTMLTemplateElement).content)
      continue
    }
    if (tag === 'base') {
      el.remove()
      continue
    }
    const equiv = el.getAttribute('http-equiv')?.trim().toLowerCase()
    if (equiv && DANGEROUS_HTTP_EQUIV.has(equiv)) el.remove()
  }
}

function scanTagEnd(src: string, start: number): number {
  let quote: string | null = null
  for (let i = start + 1; i < src.length; i++) {
    const ch = src[i]
    if (quote) {
      if (ch === quote) quote = null
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (ch === '>') {
      return i
    }
  }
  return src.length - 1
}

function stripHtmlTagsPass(src: string): string {
  let out = ''
  let i = 0
  while (i < src.length) {
    if (src.startsWith('<!--', i)) {
      const end = src.indexOf('-->', i + 4)
      i = end < 0 ? src.length : end + 3
      continue
    }
    if (src[i] === '<') {
      if (/^<!doctype\b/i.test(src.slice(i, i + 10))) {
        i = scanTagEnd(src, i) + 1
        continue
      }
      const match = /^<\/?([a-zA-Z][\w:-]*)(?=[\s/>]|$)/.exec(src.slice(i, i + 32))
      if (match && NON_DOM_STRIP_TAGS.has(match[1].toLowerCase())) {
        i = scanTagEnd(src, i) + 1
        continue
      }
    }
    out += src[i]
    i++
  }
  return out
}

export function stripDangerousHeadTags(html: string): string {
  let current = html
  for (;;) {
    const next = stripHtmlTagsPass(current)
    if (next === current) return next
    current = next
  }
}

function escapeHtmlText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function escapeHtmlAttr(value: string): string {
  return escapeHtmlText(value).replace(/"/g, '&quot;')
}

function serializeDomNode(node: Node): string {
  if (node.nodeType === 3) return escapeHtmlText(node.nodeValue ?? '')
  if (node.nodeType !== 1) return ''
  const el = node as Element
  const tag = el.tagName.toLowerCase()
  const isHtmlNs = !el.namespaceURI || el.namespaceURI === HTML_NS
  if (!isHtmlNs && tag === 'script') return ''
  let out = '<' + tag
  for (const attr of el.attributes) {
    if (!SAFE_ATTR_NAME_RE.test(attr.name)) continue
    out += ` ${attr.name}="${escapeHtmlAttr(attr.value)}"`
  }
  out += '>'
  if (isHtmlNs && VOID_HTML_TAGS.has(tag)) return out
  if (tag === 'style' || tag === 'script') {
    const body = isHtmlNs
      ? (el.textContent ?? '').replace(/<\/(style|script)/gi, '<\\/$1')
      : escapeHtmlText(el.textContent ?? '')
    return `${out}${body}</${tag}>`
  }
  const container: ParentNode = isHtmlNs && tag === 'template' ? (el as HTMLTemplateElement).content : el
  for (const child of container.childNodes) out += serializeDomNode(child)
  return `${out}</${tag}>`
}

function serializeDomChildren(parent: ParentNode | null): string {
  if (!parent) return ''
  let out = ''
  for (const child of parent.childNodes) out += serializeDomNode(child)
  return out
}

export function buildPreviewSrcDoc(
  html: string,
  options: {
    interactive: boolean
    theme: 'light' | 'dark'
    variables?: Record<string, string>
    cspOverride?: string
  },
): string {
  const csp = options.cspOverride ?? (options.interactive ? INTERACTIVE_PREVIEW_CSP : STATIC_PREVIEW_CSP)
  const css = buildTokenBridgeStyle(options.theme, options.variables)
  const injectedHead = [
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${escapeHtmlAttr(csp)}">`,
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    `<meta name="color-scheme" content="${options.theme}">`,
    `<style>${css}</style>`,
  ].join('')

  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    stripDangerousNodesInDom(doc)
    const headHtml = serializeDomChildren(doc.head)
    const bodyHtml = serializeDomChildren(doc.body)
    return `<!doctype html><html><head>${injectedHead}${headHtml}</head><body>${bodyHtml}</body></html>`
  }

  return `<!doctype html><html><head>${injectedHead}</head><body>${stripDangerousHeadTags(html)}</body></html>`
}
