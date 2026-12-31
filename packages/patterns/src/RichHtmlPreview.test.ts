import { i18n } from '@mikka/i18n'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('react-i18next', () => ({
  useTranslation: (ns: Parameters<typeof i18n.getFixedT>[1]) => ({
    t: i18n.getFixedT(null, ns ?? null),
    i18n,
  }),
}))

const fenceState = { incomplete: false }

vi.mock('streamdown/core', () => ({
  CodeBlock: (props: Record<string, unknown>) => ({ type: 'StreamdownCodeBlock', props }),
  useIsCodeFenceIncomplete: () => fenceState.incomplete,
}))

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  return {
    ...actual,
    useState: <T>(initial: T | (() => T)) => [
      typeof initial === 'function' ? (initial as () => T)() : initial,
      () => {},
    ],
    useRef: <T>(initial: T) => ({ current: initial }),
    useMemo: <T>(factory: () => T) => factory(),
    useEffect: () => {},
  }
})

import {
  INTERACTIVE_PREVIEW_CSP,
  OFFSCREEN_STOP_MS,
  PREVIEW_MAX_BYTES,
  STATIC_PREVIEW_CSP,
  buildPreviewSrcDoc,
  canRunInteractiveSandbox,
  stripDangerousHeadTags,
} from './richPreviewDocument'
import { ensureGenUiRuntime } from './genuiRuntime'
import { ArtifactMarkdownReader } from './ArtifactDetailSections'
import { McpAppSandboxHost, isSafeMcpOpenLinkUrl } from './McpAppSandboxHost'
import { RichHtmlPreview } from './RichHtmlPreview'
import { CodeBlock, resolveRichPreviewKind } from './ai-elements/code-block'

const UI_PRIMITIVES = new Set(['Button', 'SegmentedControl', 'Modal', 'Disclosure', 'SectionTabs', 'Meter'])

function findNodes(
  node: unknown,
  predicate: (el: { type: unknown; props?: Record<string, unknown> }) => boolean,
  out: { type: unknown; props?: Record<string, unknown> }[] = [],
) {
  if (!node || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const item of node) findNodes(item, predicate, out)
    return out
  }
  const el = node as { type?: unknown; props?: Record<string, unknown> }
  if (el.type !== undefined) {
    if (predicate(el as { type: unknown; props?: Record<string, unknown> }))
      out.push(el as { type: unknown; props?: Record<string, unknown> })
    if (typeof el.type === 'function' && el.props) {
      const name = (el.type as { name?: string }).name ?? ''
      if (!UI_PRIMITIVES.has(name)) {
        findNodes((el.type as (p: Record<string, unknown>) => unknown)(el.props), predicate, out)
        return out
      }
    }
    if (el.props?.children !== undefined) findNodes(el.props.children, predicate, out)
  }
  return out
}

beforeAll(async () => {
  await ensureGenUiRuntime()
})

beforeEach(async () => {
  await i18n.changeLanguage('en')
  fenceState.incomplete = false
})

afterAll(async () => {
  await i18n.changeLanguage('en')
})

describe('buildPreviewSrcDoc security & token bridge', () => {
  it('places strict CSP first in head, neutralizes comment bypass, 5-layer nested tags, and foreign SVG/MathML style mXSS', () => {
    expect(OFFSCREEN_STOP_MS).toBe(1_000)

    const exploits = [
      '<!--<head>--><p>Bypass</p>',
      '<meta http-equiv=" refresh " content="0;url=https://evil.example"><p>Ok</p>',
      '<meta http-equiv="&#114;efresh" content="0;url=https://evil.example"><p>Ok</p>',
      '<meta name=">" http-equiv="refresh" content="0;url=https://evil.example"><p>Ok</p>',
      '<me<meta>ta http-equiv="refresh" content="0;url=https://evil.example"><p>Ok</p>',
      '<me<me<me<me<meta>ta>ta>ta>ta http-equiv="refresh" content="0;url=https://evil.example"><p>Ok</p>',
      '<ba<base>se href="https://evil.example/"><p>Ok</p>',
    ]
    for (const payload of exploits) {
      const staticDoc = buildPreviewSrcDoc(payload, { interactive: false, theme: 'dark' })
      expect(staticDoc).toContain(
        `<head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${STATIC_PREVIEW_CSP}">`,
      )
      expect(staticDoc).toContain('<meta name="viewport" content="width=device-width,initial-scale=1">')
      expect(staticDoc).toContain('<meta name="color-scheme" content="dark">')
      expect(staticDoc).toContain('--background:oklch(')
      expect(staticDoc).toContain('--mikka-chat-font:')
      expect(staticDoc).toContain('max-width:100%;overflow-x:auto')
      expect(staticDoc).toContain('img,svg,canvas,video,table{max-width:100%;}')
      expect(staticDoc).not.toContain('evil.example')
      expect(staticDoc.toLowerCase()).not.toContain('<base')
      expect(staticDoc.match(/Content-Security-Policy/gi) ?? []).toHaveLength(1)
    }

    // Foreign-namespace <svg><style> mXSS via simulated DOMParser
    const origDomParser = globalThis.DOMParser
    try {
      const mxssStyle = {
        nodeType: 1,
        tagName: 'style',
        namespaceURI: 'http://www.w3.org/2000/svg',
        attributes: [],
        textContent: '</style></svg><meta http-equiv="refresh" content="0;url=https://evil.example">',
        childNodes: [],
      }
      const svgEl = {
        nodeType: 1,
        tagName: 'svg',
        namespaceURI: 'http://www.w3.org/2000/svg',
        attributes: [],
        childNodes: [mxssStyle],
      }
      const fakeDoc = {
        querySelectorAll: () => [],
        head: { childNodes: [] },
        body: { childNodes: [svgEl] },
      }
      Object.defineProperty(globalThis, 'DOMParser', {
        configurable: true,
        value: class {
          parseFromString() {
            return fakeDoc
          }
        },
      })
      const domDoc = buildPreviewSrcDoc(
        '<svg><style>&lt;/style&gt;&lt;/svg&gt;&lt;meta http-equiv="refresh" content="0;url=https://evil.example"&gt;</style></svg>',
        { interactive: false, theme: 'light' },
      )
      expect(domDoc).not.toContain('<meta http-equiv="refresh"')
      expect(domDoc).toContain('&lt;/style&gt;&lt;/svg&gt;&lt;meta')
    } finally {
      Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: origDomParser })
    }

    const cjkFontStack =
      "'Inter Variable', 'PingFang SC', 'Hiragino Sans GB', 'HarmonyOS Sans SC', 'Microsoft YaHei', 'Noto Sans CJK SC', 'Noto Sans SC', system-ui, -apple-system, sans-serif"
    const interactiveDoc = buildPreviewSrcDoc('<div>Demo</div>', {
      interactive: true,
      theme: 'light',
      variables: {
        '--background': 'oklch(1 0 0)',
        '--foreground': 'red;}</style><script>alert(1)</script>',
        '--mikka-chat-font': cjkFontStack,
      },
    })
    expect(interactiveDoc).toContain(INTERACTIVE_PREVIEW_CSP)
    expect(interactiveDoc).toContain('<meta name="color-scheme" content="light">')
    expect(interactiveDoc).toContain(`--mikka-chat-font:${cjkFontStack}`)
    expect(interactiveDoc).not.toContain('<script>alert(1)</script>')
    expect(stripDangerousHeadTags('<BASE href="https://x.test"><p>ok</p>')).toBe('<p>ok</p>')
  })

  it('disables interactive sandbox in both bundled mikka: and hosted Electron runtimes', () => {
    const origLocation = globalThis.location
    const origWindow = globalThis.window
    try {
      Object.defineProperty(globalThis, 'location', {
        configurable: true,
        value: { protocol: 'https:' },
      })
      Object.defineProperty(globalThis, 'window', { configurable: true, value: {} })
      expect(canRunInteractiveSandbox()).toBe(true)

      Object.defineProperty(globalThis, 'location', {
        configurable: true,
        value: { protocol: 'mikka:' },
      })
      expect(canRunInteractiveSandbox()).toBe(false)

      Object.defineProperty(globalThis, 'location', {
        configurable: true,
        value: { protocol: 'https:' },
      })
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: { mikka: { app: { runtime: 'electron' } } },
      })
      expect(canRunInteractiveSandbox()).toBe(false)
    } finally {
      Object.defineProperty(globalThis, 'location', { configurable: true, value: origLocation })
      Object.defineProperty(globalThis, 'window', { configurable: true, value: origWindow })
    }
  })
})

describe('CodeBlock streaming freeze, RichHtmlPreview, SharedArtifact, and McpAppSandboxHost', () => {
  it('renders plain CodeBlock while streaming or incomplete and upgrades settled html/svg fences', () => {
    expect(resolveRichPreviewKind('html')).toBe('html')
    expect(resolveRichPreviewKind('SVG')).toBe('svg')
    expect(resolveRichPreviewKind('ts')).toBeNull()

    const streamingTree = CodeBlock({ code: '<p>Live</p>', language: 'html', streaming: true })
    expect(findNodes(streamingTree, (el) => el.props?.['data-slot'] === 'code-block')).toHaveLength(1)
    expect(findNodes(streamingTree, (el) => el.props?.kind === 'html')).toHaveLength(0)

    fenceState.incomplete = true
    const incompleteTree = CodeBlock({ code: '<svg><rect/></svg>', language: 'svg', streaming: false })
    expect(findNodes(incompleteTree, (el) => el.props?.['data-slot'] === 'code-block')).toHaveLength(1)

    fenceState.incomplete = false
    const settledHtml = CodeBlock({ code: '<p>Settled</p>', language: 'html', streaming: false })
    expect(
      findNodes(settledHtml, (el) => el.props?.kind === 'html' && el.props?.source === '<p>Settled</p>'),
    ).toHaveLength(1)

    const oversized = RichHtmlPreview({ kind: 'html', source: 'x'.repeat(PREVIEW_MAX_BYTES + 10) })
    expect(findNodes(oversized, (el) => el.props?.['data-slot'] === 'rich-preview-limit')).toHaveLength(1)
    expect(findNodes(oversized, (el) => el.type === 'iframe')).toHaveLength(0)
  })

  it('defaults HTML preview to static sandbox="", renders SVG through <img>, and locks SharedArtifact & McpAppSandboxHost', () => {
    const htmlTree = RichHtmlPreview({ kind: 'html', source: '<p>Hello</p>', allowInteractive: true })
    const iframes = findNodes(htmlTree, (el) => el.type === 'iframe')
    expect(iframes).toHaveLength(1)
    expect(iframes[0].props?.sandbox).toBe('')
    expect(iframes[0].props?.referrerPolicy).toBe('no-referrer')

    const svgTree = RichHtmlPreview({
      kind: 'svg',
      source: '<svg viewBox="0 0 10 10"><script>x()</script><circle cx="5" cy="5" r="4"/></svg>',
    })
    const imgs = findNodes(svgTree, (el) => el.type === 'img')
    expect(imgs).toHaveLength(1)
    expect(String(imgs[0].props?.src)).toMatch(/^data:image\/svg\+xml;charset=utf-8,/)
    expect(decodeURIComponent(String(imgs[0].props?.src))).not.toContain('<script')
    expect(findNodes(svgTree, (el) => el.type === 'svg')).toHaveLength(0)

    const badSvgTree = RichHtmlPreview({ kind: 'svg', source: '<div>not svg</div>' })
    expect(findNodes(badSvgTree, (el) => el.type === 'img')).toHaveLength(0)
    expect(findNodes(badSvgTree, (el) => el.props?.['data-slot'] === 'rich-preview-fallback')).toHaveLength(1)

    const sharedReader = ArtifactMarkdownReader({
      content: '```html\n<p>Hi</p>\n```',
      allowInteractive: false,
    })
    expect(
      findNodes(sharedReader, (el) => el.props?.allowInteractive === false).length,
    ).toBeGreaterThanOrEqual(2)

    expect(isSafeMcpOpenLinkUrl('https://docs.example.com/a')).toBe(true)
    expect(isSafeMcpOpenLinkUrl('http://insecure.example.com')).toBe(false)

    const oversizedMcp = McpAppSandboxHost({
      app: {
        resourceUri: 'ui://big/app',
        mimeType: 'text/html;profile=mcp-app',
        html: 'a'.repeat(PREVIEW_MAX_BYTES + 10),
      },
      allowInteractive: true,
    })
    expect(findNodes(oversizedMcp, (el) => el.props?.['data-slot'] === 'mcp-app-fallback')).toHaveLength(1)
    expect(findNodes(oversizedMcp, (el) => el.type === 'iframe')).toHaveLength(0)
  })
})
