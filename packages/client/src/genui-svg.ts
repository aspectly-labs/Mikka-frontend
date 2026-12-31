export const MAX_PREVIEW_BYTES = 262_144

const MAX_SVG_NODES = 2_000
const MAX_SVG_DEPTH = 32
const MAX_SVG_USE_COUNT = 32
const SVG_NS = 'http://www.w3.org/2000/svg'
const SAFE_ID_RE = /^[A-Za-z_][\w.-]*$/
const SAFE_FRAGMENT_RE = /^#([A-Za-z_][\w.-]*)$/
const SAFE_URL_FRAGMENT_RE = /^url\(\s*#([A-Za-z_][\w.-]*)\s*\)$/i

const ALLOWED_TAGS = new Set([
  'svg',
  'g',
  'defs',
  'title',
  'desc',
  'symbol',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'path',
  'text',
  'tspan',
  'linearGradient',
  'radialGradient',
  'stop',
  'clipPath',
  'mask',
  'pattern',
  'marker',
  'use',
])

const ALLOWED_ATTRS = new Set([
  'id',
  'viewBox',
  'width',
  'height',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'd',
  'points',
  'dx',
  'dy',
  'transform',
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-miterlimit',
  'opacity',
  'color',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'text-anchor',
  'dominant-baseline',
  'letter-spacing',
  'word-spacing',
  'offset',
  'stop-color',
  'stop-opacity',
  'gradientUnits',
  'gradientTransform',
  'spreadMethod',
  'fx',
  'fy',
  'fr',
  'patternUnits',
  'patternContentUnits',
  'patternTransform',
  'clipPathUnits',
  'maskUnits',
  'maskContentUnits',
  'markerWidth',
  'markerHeight',
  'refX',
  'refY',
  'orient',
  'markerUnits',
  'preserveAspectRatio',
  'clip-rule',
  'visibility',
  'display',
  'vector-effect',
  'paint-order',
  'aria-label',
  'role',
  'focusable',
])

const FRAGMENT_URL_ATTRS = new Set(['clip-path', 'mask', 'marker-start', 'marker-mid', 'marker-end'])
const HREF_ALLOWED_TAGS = new Set(['use', 'linearGradient', 'radialGradient', 'pattern'])
const TEXT_CONTAINER_TAGS = new Set(['title', 'desc', 'text', 'tspan'])

const encoder = new TextEncoder()

export const utf8ByteLength = (text: string): number => encoder.encode(text).byteLength

export type SvgPreparationResult =
  | { ok: true; dataUrl: string; byteLength: number }
  | { ok: false; reason: 'empty' | 'too_large' | 'invalid_svg' }

type XmlElement = {
  tag: string
  attrs: Map<string, string>
  children: (XmlElement | string)[]
}

function decodeXmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_m, ref: string) => {
    if (ref === 'amp') return '&'
    if (ref === 'lt') return '<'
    if (ref === 'gt') return '>'
    if (ref === 'quot') return '"'
    if (ref === 'apos') return "'"
    const code = ref.startsWith('#x') ? Number.parseInt(ref.slice(2), 16) : Number.parseInt(ref.slice(1), 10)
    if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return ''
    return String.fromCodePoint(code)
  })
}

function escapeXmlText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function escapeXmlAttr(value: string): string {
  return escapeXmlText(value).replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

type ParserState = { src: string; pos: number; nodes: number }

function skipWsAndComments(st: ParserState): boolean {
  while (st.pos < st.src.length) {
    while (st.pos < st.src.length && /\s/.test(st.src[st.pos])) st.pos++
    if (st.src.startsWith('<!--', st.pos)) {
      const end = st.src.indexOf('-->', st.pos + 4)
      if (end < 0) return false
      st.pos = end + 3
      continue
    }
    break
  }
  return true
}

function readXmlName(st: ParserState): string | null {
  const start = st.pos
  if (start >= st.src.length || !/[A-Za-z_:]/.test(st.src[start])) return null
  st.pos++
  while (st.pos < st.src.length && /[\w:.-]/.test(st.src[st.pos])) st.pos++
  return st.src.slice(start, st.pos)
}

function parseAttributes(st: ParserState): Map<string, string> | null {
  const attrs = new Map<string, string>()
  while (st.pos < st.src.length) {
    while (st.pos < st.src.length && /\s/.test(st.src[st.pos])) st.pos++
    if (st.src[st.pos] === '>' || st.src.startsWith('/>', st.pos)) return attrs
    const name = readXmlName(st)
    if (!name || attrs.has(name)) return null
    while (st.pos < st.src.length && /\s/.test(st.src[st.pos])) st.pos++
    if (st.src[st.pos] !== '=') return null
    st.pos++
    while (st.pos < st.src.length && /\s/.test(st.src[st.pos])) st.pos++
    const quote = st.src[st.pos]
    if (quote !== '"' && quote !== "'") return null
    st.pos++
    const valStart = st.pos
    const close = st.src.indexOf(quote, valStart)
    if (close < 0) return null
    const rawVal = st.src.slice(valStart, close)
    if (rawVal.includes('<')) return null
    attrs.set(name, decodeXmlEntities(rawVal))
    st.pos = close + 1
  }
  return null
}

function parseXmlElement(st: ParserState, depth: number): XmlElement | null {
  if (depth > MAX_SVG_DEPTH || ++st.nodes > MAX_SVG_NODES || st.src[st.pos] !== '<') return null
  st.pos++
  const tag = readXmlName(st)
  if (!tag) return null
  const attrs = parseAttributes(st)
  if (!attrs) return null
  if (st.src.startsWith('/>', st.pos)) {
    st.pos += 2
    return { tag, attrs, children: [] }
  }
  if (st.src[st.pos] !== '>') return null
  st.pos++

  const children: (XmlElement | string)[] = []
  while (st.pos < st.src.length) {
    if (st.src.startsWith('<!--', st.pos)) {
      const end = st.src.indexOf('-->', st.pos + 4)
      if (end < 0) return null
      st.pos = end + 3
      continue
    }
    if (st.src.startsWith('</', st.pos)) {
      st.pos += 2
      const closeTag = readXmlName(st)
      while (st.pos < st.src.length && /\s/.test(st.src[st.pos])) st.pos++
      if (closeTag !== tag || st.src[st.pos] !== '>') return null
      st.pos++
      return { tag, attrs, children }
    }
    if (st.src[st.pos] === '<') {
      if (st.src.startsWith('<!', st.pos) || st.src.startsWith('<?', st.pos)) return null
      const child = parseXmlElement(st, depth + 1)
      if (!child) return null
      children.push(child)
      continue
    }
    const nextTag = st.src.indexOf('<', st.pos)
    if (nextTag < 0) return null
    const text = decodeXmlEntities(st.src.slice(st.pos, nextTag))
    if (text.trim()) children.push(text)
    st.pos = nextTag
  }
  return null
}

function parseStrictXml(raw: string): XmlElement | null {
  let src = raw.trim()
  if (src.startsWith('<?xml')) {
    const end = src.indexOf('?>')
    if (end < 0) return null
    src = src.slice(end + 2)
  }
  if (/<!(?:DOCTYPE|ENTITY|ELEMENT|ATTLIST|NOTATION|\[CDATA\[)|<\?/i.test(src)) return null
  const st: ParserState = { src, pos: 0, nodes: 0 }
  if (!skipWsAndComments(st) || st.src[st.pos] !== '<') return null
  const root = parseXmlElement(st, 1)
  if (!root || !skipWsAndComments(st) || st.pos !== st.src.length) return null
  return root
}

const XLINK_NS = 'http://www.w3.org/1999/xlink'
const UNSAFE_ATTR_VALUE_RE = new RegExp(
  '\\\\|expression\\s*\\(|' + ['java', 'script:'].join('') + '|vbscript:|@import',
  'i',
)

function sanitizeAttrValue(tag: string, name: string, value: string): [string, string] | null {
  const trimmed = value.trim()
  if (name === 'xmlns') return trimmed === SVG_NS ? ['xmlns', SVG_NS] : null
  if (name === 'href' || name === 'xlink:href') {
    if (!HREF_ALLOWED_TAGS.has(tag)) return null
    const match = SAFE_FRAGMENT_RE.exec(trimmed)
    return match ? ['href', '#' + match[1]] : null
  }
  if (name.includes(':') || !ALLOWED_ATTRS.has(name) || UNSAFE_ATTR_VALUE_RE.test(trimmed)) return null
  if (name === 'id') return SAFE_ID_RE.test(trimmed) ? ['id', trimmed] : null
  if (FRAGMENT_URL_ATTRS.has(name)) {
    if (trimmed.toLowerCase() === 'none') return [name, 'none']
    const match = SAFE_URL_FRAGMENT_RE.exec(trimmed)
    return match ? [name, `url(#${match[1]})`] : null
  }
  if ((name === 'fill' || name === 'stroke') && /url\s*\(/i.test(trimmed)) {
    const match = SAFE_URL_FRAGMENT_RE.exec(trimmed)
    return match ? [name, `url(#${match[1]})`] : null
  }
  return [name, value]
}

type SanitizeContext = {
  useCount: number
  definedIds: Set<string>
  usedRefs: string[]
  containsUseIds: Set<string>
}

function sanitizeNode(
  node: XmlElement,
  inDefContainer: boolean,
  ancestorIds: readonly string[],
  ctx: SanitizeContext,
): XmlElement | null {
  if (node.tag.includes(':') || !ALLOWED_TAGS.has(node.tag)) return null
  for (const [k, v] of node.attrs) {
    if (k === 'xmlns' && v.trim() !== SVG_NS) return null
    if (k === 'xmlns:xlink' && v.trim() !== XLINK_NS) return null
    if (k.startsWith('xmlns:') && k !== 'xmlns:xlink') return null
  }
  if (node.tag === 'use') {
    if (inDefContainer || ++ctx.useCount > MAX_SVG_USE_COUNT) return null
  }

  const cleanAttrs = new Map<string, string>()
  let ownId: string | null = null
  for (const [k, v] of node.attrs) {
    const safe = sanitizeAttrValue(node.tag, k, v)
    if (!safe) continue
    if (safe[0] === 'id') {
      ownId = safe[1]
      ctx.definedIds.add(safe[1])
    }
    if (node.tag === 'use' && safe[0] === 'href') ctx.usedRefs.push(safe[1].slice(1))
    cleanAttrs.set(safe[0], safe[1])
  }
  if (node.tag === 'use') {
    if (!cleanAttrs.has('href')) return null
    for (const id of ancestorIds) ctx.containsUseIds.add(id)
    if (ownId) ctx.containsUseIds.add(ownId)
  }

  const nextInDef = inDefContainer || node.tag === 'defs' || node.tag === 'symbol'
  const nextAncestors = ownId ? [...ancestorIds, ownId] : ancestorIds
  const cleanChildren: (XmlElement | string)[] = []
  for (const child of node.children) {
    if (typeof child === 'string') {
      if (TEXT_CONTAINER_TAGS.has(node.tag)) cleanChildren.push(child)
    } else {
      const safeChild = sanitizeNode(child, nextInDef, nextAncestors, ctx)
      if (safeChild) cleanChildren.push(safeChild)
    }
  }
  return { tag: node.tag, attrs: cleanAttrs, children: cleanChildren }
}

function serializeXmlElement(el: XmlElement): string {
  let out = '<' + el.tag
  for (const [k, v] of el.attrs) out += ` ${k}="${escapeXmlAttr(v)}"`
  if (!el.children.length) return out + '/>'
  out += '>'
  for (const child of el.children) {
    out += typeof child === 'string' ? escapeXmlText(child) : serializeXmlElement(child)
  }
  return out + `</${el.tag}>`
}

export function prepareSvgDataUrl(raw: string): SvgPreparationResult {
  const trimmed = raw.trim()
  if (!trimmed) return { ok: false, reason: 'empty' }
  if (utf8ByteLength(trimmed) > MAX_PREVIEW_BYTES) return { ok: false, reason: 'too_large' }

  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(trimmed, 'image/svg+xml')
    if (doc.querySelector('parsererror')) return { ok: false, reason: 'invalid_svg' }
  }

  const parsed = parseStrictXml(trimmed)
  if (!parsed || parsed.tag !== 'svg') return { ok: false, reason: 'invalid_svg' }

  const ctx: SanitizeContext = {
    useCount: 0,
    definedIds: new Set(),
    usedRefs: [],
    containsUseIds: new Set(),
  }
  const clean = sanitizeNode(parsed, false, [], ctx)
  if (!clean) return { ok: false, reason: 'invalid_svg' }
  if (ctx.usedRefs.some((id) => !ctx.definedIds.has(id) || ctx.containsUseIds.has(id))) {
    return { ok: false, reason: 'invalid_svg' }
  }
  clean.attrs.set('xmlns', SVG_NS)

  const serialized = serializeXmlElement(clean)
  const byteLength = utf8ByteLength(serialized)
  if (byteLength > MAX_PREVIEW_BYTES) return { ok: false, reason: 'too_large' }
  return {
    ok: true,
    dataUrl: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(serialized),
    byteLength,
  }
}
