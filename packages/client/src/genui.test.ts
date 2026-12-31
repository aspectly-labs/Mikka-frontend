import { describe, expect, it } from 'vitest'
import {
  MAX_PREVIEW_BYTES,
  MAX_UI_SPEC_DEPTH,
  MAX_UI_SPEC_NODES,
  extractStructuredCardFromTool,
  isSafeGitHubPullUrl,
  parseStructuredCard,
  prepareSvgDataUrl,
  serializeCardToMarkdown,
  type UiSpecNode,
} from './genui'
import { MCP_APP_MIME_TYPE } from './mcp-app-protocol'
import { detail } from './thread'
import { threadMessages } from './thread-messages'

const UNSAFE_SCRIPT_URL = 'java' + 'script:alert(1)'

describe('genui StructuredCard schemas and bounds', () => {
  it('accepts all 7 StructuredCard variants and rejects malformed payloads', () => {
    const cards = [
      {
        version: 1,
        id: 'plan-1',
        kind: 'plan_approval',
        title: 'Roll out sandbox',
        summary: 'Two-layer preview.',
        sections: [{ heading: 'Scope', body: 'Client and patterns' }],
        criteria: ['Zero XSS'],
        status: 'pending',
      },
      {
        version: 1,
        id: 'clarify-1',
        kind: 'clarify_choice',
        question: 'Select preview default',
        options: [
          { id: 'static', label: 'Static sandbox', recommended: true },
          { id: 'code', label: 'Source only' },
        ],
      },
      {
        version: 1,
        id: 'diff-1',
        kind: 'diff_summary',
        turnRunId: '00000000-0000-4000-8000-000000000001',
        fileCount: 2,
        files: ['a.ts', 'b.ts'],
        additions: 12,
        deletions: 3,
        state: 'ready',
      },
      {
        version: 1,
        id: 'pr-1',
        kind: 'pr_ci_status',
        title: 'Add GenUI',
        url: 'https://github.com/aspectly-labs/Mikka-frontend/pull/88',
        state: 'open',
        branch: 'feat/genui',
        additions: 400,
        deletions: 12,
        checks: { passed: 4, failed: 0, pending: 1, skipped: 0 },
      },
      {
        version: 1,
        id: 'art-1',
        kind: 'artifact_ref',
        artifactId: 'art-123',
        title: 'architecture.svg',
        artifactKind: 'markdown',
        artifactVersion: 2,
      },
      {
        version: 1,
        id: 'mcp-1',
        kind: 'plugin_mcp_result',
        toolName: 'linear.search',
        summary: 'Found 3 issues',
        status: 'completed',
        mcpApp: { resourceUri: 'ui://linear/board', mimeType: MCP_APP_MIME_TYPE },
      },
      {
        version: 1,
        id: 'spec-1',
        kind: 'ui_spec',
        title: 'Release readiness',
        nodes: [
          {
            id: 'stack-1',
            type: 'stack',
            direction: 'horizontal',
            gap: 'md',
            children: [
              {
                id: 'm1',
                type: 'metric',
                label: 'Pass rate',
                value: '98%',
                delta: '+2%',
                tone: 'success',
                progress: 98,
              },
              {
                id: 'sec-1',
                type: 'section',
                title: 'Details',
                collapsible: true,
                defaultOpen: false,
                children: [
                  {
                    id: 'chk-1',
                    type: 'checklist',
                    items: [{ id: 'c1', label: 'Run unit tests', status: 'done', checkable: true }],
                  },
                ],
              },
            ],
          },
          {
            id: 'cmp-1',
            type: 'compare',
            items: [
              {
                id: 'a',
                title: 'Static',
                badge: 'Default',
                tone: 'success',
                points: [{ label: 'Scripts', value: 'Off' }],
              },
              { id: 'b', title: 'Interactive', points: [{ label: 'Scripts', value: 'Opt-in' }] },
            ],
          },
          {
            id: 'tbl-1',
            type: 'table',
            title: 'Checks',
            columns: ['Gate', 'Status'],
            rows: [['lint', 'ok']],
          },
          {
            id: 'diff-node',
            type: 'diff',
            path: 'src/app.ts',
            patch: '@@ -1 +1 @@\n-old\n+new',
            status: 'modified',
          },
          {
            id: 'tabs-1',
            type: 'tabs',
            defaultTab: 't1',
            items: [
              {
                id: 't1',
                label: 'Summary',
                badge: 1,
                children: [{ id: 'm2', type: 'metric', label: 'Size', value: '11 KB' }],
              },
            ],
          },
        ],
      },
    ]

    for (const candidate of cards) {
      const parsed = parseStructuredCard(candidate)
      expect(parsed, `expected ${candidate.kind} to parse`).not.toBeNull()
      expect(parsed?.kind).toBe(candidate.kind)
    }

    expect(parseStructuredCard({ version: 2, id: 'x', kind: 'ui_spec', nodes: [] })).toBeNull()
    expect(
      parseStructuredCard({
        version: 1,
        id: 'bad-pr',
        kind: 'pr_ci_status',
        url: 'https://evil.example/pull/1',
        state: 'open',
      }),
    ).toBeNull()
    expect(
      parseStructuredCard({
        version: 1,
        id: 'bad-mcp',
        kind: 'plugin_mcp_result',
        toolName: 'x',
        summary: 'y',
        status: 'completed',
        mcpApp: { resourceUri: 'https://not-ui.example/app' },
      }),
    ).toBeNull()
  })

  it('enforces max ui_spec depth (4) and max node count (60)', () => {
    const leaf: UiSpecNode = { id: 'leaf', type: 'metric', label: 'Deep', value: '1' }
    const makeNested = (depth: number): UiSpecNode => {
      let cur: UiSpecNode = leaf
      for (let i = 1; i < depth; i++) {
        cur = { id: 's-' + i, type: 'stack', direction: 'vertical', children: [cur] }
      }
      return cur
    }

    expect(
      parseStructuredCard({ version: 1, id: 'd4', kind: 'ui_spec', nodes: [makeNested(MAX_UI_SPEC_DEPTH)] }),
    ).not.toBeNull()
    expect(
      parseStructuredCard({
        version: 1,
        id: 'd5',
        kind: 'ui_spec',
        nodes: [makeNested(MAX_UI_SPEC_DEPTH + 1)],
      }),
    ).toBeNull()

    const atCap = Array.from({ length: MAX_UI_SPEC_NODES }, (_, i) => ({
      id: 'm-' + i,
      type: 'metric' as const,
      label: 'L' + i,
      value: String(i),
    }))
    expect(parseStructuredCard({ version: 1, id: 'n60', kind: 'ui_spec', nodes: atCap })).not.toBeNull()
    expect(
      parseStructuredCard({
        version: 1,
        id: 'n61',
        kind: 'ui_spec',
        nodes: [...atCap, { id: 'overflow', type: 'metric', label: 'Over', value: '61' }],
      }),
    ).toBeNull()
  })

  it('extracts completed mikka.ui.v1 and SEP-1865 tool cards and ignores running or malformed payloads', () => {
    const validTool = extractStructuredCardFromTool({
      id: 'call-1',
      name: 'metrics',
      status: 'completed',
      output: {
        kind: 'mikka.ui.v1',
        card: {
          kind: 'ui_spec',
          nodes: [{ id: 'm1', type: 'metric', label: 'Latency', value: '42ms' }],
        },
      },
    })
    expect(validTool?.kind).toBe('ui_spec')
    expect(validTool?.id).toBe('call-1')

    expect(
      extractStructuredCardFromTool({
        id: 'call-running',
        name: 'metrics',
        status: 'running',
        output: {
          kind: 'mikka.ui.v1',
          card: { kind: 'ui_spec', nodes: [{ id: 'm1', type: 'metric', label: 'Latency', value: '42ms' }] },
        },
      }),
    ).toBeNull()

    const mcpTool = extractStructuredCardFromTool({
      id: 'call-mcp',
      name: 'dashboard.view',
      status: 'completed',
      output: {
        summary: 'Live metrics board',
        _meta: { ui: { resourceUri: 'ui://metrics/board', html: '<p>Hi</p>' } },
      },
    })
    expect(mcpTool?.kind).toBe('plugin_mcp_result')
    if (mcpTool?.kind === 'plugin_mcp_result') {
      expect(mcpTool.mcpApp?.resourceUri).toBe('ui://metrics/board')
    }

    expect(
      extractStructuredCardFromTool({
        id: 'call-bad',
        name: 'broken',
        status: 'completed',
        output: { kind: 'mikka.ui.v1', card: { kind: 'ui_spec', nodes: [] } },
      }),
    ).toBeNull()
  })

  it('serializes StructuredCard losslessly to clean standard Markdown', () => {
    const card = parseStructuredCard({
      version: 1,
      id: 'md-1',
      kind: 'ui_spec',
      title: 'Status',
      nodes: [
        { id: 'm1', type: 'metric', label: 'Coverage', value: '94%', delta: '+3%', progress: 94 },
        { id: 't1', type: 'table', title: 'Suites', columns: ['Name', 'Result'], rows: [['unit', 'pass']] },
        {
          id: 'c1',
          type: 'checklist',
          items: [
            { id: 'i1', label: 'Build', status: 'done' },
            { id: 'i2', label: 'Deploy', status: 'pending', detail: 'waiting' },
          ],
        },
      ],
    })
    expect(card).not.toBeNull()
    const md = serializeCardToMarkdown(card!)
    expect(md).toContain('### Status')
    expect(md).toContain('- **Coverage**: 94% (+3%) [94%]')
    expect(md).toContain('| Name | Result |')
    expect(md).toContain('- [x] Build')
    expect(md).toContain('- [ ] Deploy — waiting')

    const withFallback = parseStructuredCard({
      version: 1,
      id: 'md-2',
      kind: 'artifact_ref',
      artifactId: 'a1',
      title: 'Report',
      artifactKind: 'markdown',
      fallbackMarkdown: 'Explicit markdown summary.',
    })
    expect(serializeCardToMarkdown(withFallback!)).toBe('Explicit markdown summary.')
  })

  it('validates GitHub PR URLs strictly', () => {
    expect(isSafeGitHubPullUrl('https://github.com/aspectly-labs/Mikka-frontend/pull/75')).toBe(true)
    expect(isSafeGitHubPullUrl('https://github.com/aspectly-labs/Mikka-frontend/issues/75')).toBe(false)
    expect(isSafeGitHubPullUrl(UNSAFE_SCRIPT_URL)).toBe(false)
  })
})

describe('prepareSvgDataUrl', () => {
  it('injects xmlns and strips script, foreignObject, event handlers, and external hrefs while preserving local fragments', () => {
    const dirty = [
      '<?xml version="1.0"?>',
      '<svg viewBox="0 0 100 100" onload="alert(1)">',
      '<defs><linearGradient id="grad_1"></linearGradient></defs>',
      '<script>alert(1)</script>',
      '<foreignObject width="50" height="50"><body onclick="x()">Hi</body></foreignObject>',
      '<a href="' + UNSAFE_SCRIPT_URL + '"><text>drop me</text></a>',
      '<rect width="10" height="10" fill="url(#grad_1)" onclick="bad()"/>',
      '<use xlink:href="https://evil.example/sprite.svg#a"/>',
      '<use href="#grad_1"/>',
      '<style>@import url("https://evil.example/a.css"); .x { fill: url(https://evil.example/b); }</style>',
      '</svg>',
    ].join('')

    const result = prepareSvgDataUrl(dirty)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.dataUrl.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true)
    const decoded = decodeURIComponent(result.dataUrl.slice('data:image/svg+xml;charset=utf-8,'.length))
    expect(decoded).toContain('xmlns="http://www.w3.org/2000/svg"')
    expect(decoded.toLowerCase()).not.toContain('<script')
    expect(decoded.toLowerCase()).not.toContain('foreignobject')
    expect(decoded.toLowerCase()).not.toContain('onload=')
    expect(decoded.toLowerCase()).not.toContain('onclick=')
    expect(decoded).not.toContain('evil.example')
    expect(decoded).not.toContain(UNSAFE_SCRIPT_URL)
    expect(decoded).toContain('href="#grad_1"')
    expect(decoded).toContain('url(#grad_1)')
  })

  it('rejects empty, non-SVG markup, oversized payloads, and all 4 adversarial SVG attack classes', () => {
    expect(prepareSvgDataUrl('   ')).toEqual({ ok: false, reason: 'empty' })
    expect(prepareSvgDataUrl('<div>not svg</div>')).toEqual({ ok: false, reason: 'invalid_svg' })
    expect(prepareSvgDataUrl('<svg><rect/></svg><script>x</script>')).toEqual({
      ok: false,
      reason: 'invalid_svg',
    })
    const oversized = '<svg>' + 'a'.repeat(MAX_PREVIEW_BYTES + 16) + '</svg>'
    expect(prepareSvgDataUrl(oversized)).toEqual({ ok: false, reason: 'too_large' })

    // 1) Split/obfuscated tag & attribute regex bypasses
    expect(prepareSvgDataUrl('<svg><sc href="http://evil.example"ript>alert(1)</script></svg>').ok).toBe(
      false,
    )
    expect(prepareSvgDataUrl('<svg><rect on href="http://evil.example"load="alert(1)"/></svg>').ok).toBe(
      false,
    )

    // 2) XML namespace prefix attacks (<s:script>, x:href)
    expect(
      prepareSvgDataUrl(
        '<svg xmlns="http://www.w3.org/2000/svg" xmlns:s="http://www.w3.org/2000/svg"><s:script>alert(1)</s:script><rect width="10" height="10"/></svg>',
      ).ok,
    ).toBe(false)
    const nsAttr = prepareSvgDataUrl(
      '<svg xmlns="http://www.w3.org/2000/svg"><rect x:href="https://evil.example" width="10" height="10"/></svg>',
    )
    expect(nsAttr.ok).toBe(true)
    if (nsAttr.ok) expect(decodeURIComponent(nsAttr.dataUrl)).not.toContain('evil.example')

    // 3) SMIL (<set>, <animate>), <style> @\69mport, and DOCTYPE/ENTITY
    const smil = prepareSvgDataUrl(
      '<svg viewBox="0 0 10 10"><style>@\\69mport url(https://evil.example/a.css);</style><set attributeName="href" to="https://evil.example"/><animate attributeName="x" from="0" to="10"/><rect width="8" height="8"/></svg>',
    )
    expect(smil.ok).toBe(true)
    if (smil.ok) {
      const decoded = decodeURIComponent(smil.dataUrl)
      expect(decoded).not.toContain('<style')
      expect(decoded).not.toContain('<set')
      expect(decoded).not.toContain('<animate')
      expect(decoded).not.toContain('evil.example')
    }
    expect(
      prepareSvgDataUrl('<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg>&xxe;</svg>').ok,
    ).toBe(false)

    // 4) Billion-Laughs <use> inside <defs> stripped; > 32 <use> capped
    const billionLaughs = prepareSvgDataUrl(
      '<svg viewBox="0 0 10 10"><defs><g id="a"><rect width="1" height="1"/></g><g id="b"><use href="#a"/><use href="#a"/></g></defs><use href="#b"/></svg>',
    )
    expect(billionLaughs.ok).toBe(true)
    if (billionLaughs.ok) expect(decodeURIComponent(billionLaughs.dataUrl)).not.toContain('href="#a"')

    const manyUses = Array.from({ length: 40 }, () => '<use href="#box"/>').join('')
    const capUses = prepareSvgDataUrl(
      `<svg viewBox="0 0 10 10"><defs><rect id="box" width="1" height="1"/></defs>${manyUses}</svg>`,
    )
    expect(capUses.ok).toBe(true)
    if (capUses.ok) {
      const count = (decodeURIComponent(capUses.dataUrl).match(/<use\b/g) ?? []).length
      expect(count).toBeLessThanOrEqual(32)
    }

    // 5) <g id><use> self-loop & multi-level amplification fail closed
    expect(prepareSvgDataUrl('<svg viewBox="0 0 10 10"><g id="loop"><use href="#loop"/></g></svg>').ok).toBe(
      false,
    )
    expect(
      prepareSvgDataUrl(
        '<svg viewBox="0 0 10 10"><g id="g0"><rect width="1" height="1"/></g><g id="g1"><use href="#g0"/><use href="#g0"/></g><use href="#g1"/></svg>',
      ).ok,
    ).toBe(false)

    // 6) CSS escape backslash in presentation attrs & bogus xmlns:xlink
    const cssEsc = prepareSvgDataUrl(
      '<svg viewBox="0 0 10 10"><rect fill="\\75rl(https://evil.example/x)" width="5" height="5"/></svg>',
    )
    expect(cssEsc.ok).toBe(true)
    if (cssEsc.ok) expect(decodeURIComponent(cssEsc.dataUrl)).not.toContain('evil.example')
    expect(
      prepareSvgDataUrl(
        '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="https://evil.example"><rect width="5" height="5"/></svg>',
      ).ok,
    ).toBe(false)
  })

  it('rejects whitespace-only IDs and duplicate sibling IDs and escapes Markdown tables and diff fences', () => {
    expect(
      parseStructuredCard({
        version: 1,
        id: '   ',
        kind: 'ui_spec',
        nodes: [{ id: 'm1', type: 'metric', label: 'A', value: '1' }],
      }),
    ).toBeNull()
    expect(
      parseStructuredCard({
        version: 1,
        id: 'dup-siblings',
        kind: 'ui_spec',
        nodes: [
          { id: 'same', type: 'metric', label: 'A', value: '1' },
          { id: 'same', type: 'metric', label: 'B', value: '2' },
        ],
      }),
    ).toBeNull()

    const card = parseStructuredCard({
      version: 1,
      id: 'md-escape',
      kind: 'ui_spec',
      nodes: [
        {
          id: 'tbl',
          type: 'table',
          title: 'Matrix',
          columns: ['Col | 1', 'Col 2'],
          rows: [['a | b\nc', 'd']],
        },
        {
          id: 'df',
          type: 'diff',
          path: 'README.md',
          patch: '+```ts\n+const x = 1\n+```',
        },
      ],
    })
    expect(card).not.toBeNull()
    const md = serializeCardToMarkdown(card!)
    expect(md).toContain('Col \\| 1')
    expect(md).toContain('a \\| b c')
    expect(md).toContain('````diff')
  })
})

describe('threadMessages data-card projection', () => {
  it('upserts data-card envelopes by trimmed card id, drops unknown kinds, and strips data on tool chunks', () => {
    const id = '00000000-0000-4000-8000-000000000001'
    const runId = '00000000-0000-4000-8000-000000000002'
    const parsed = detail.parse({
      thread: {
        id,
        threadId: id,
        issueId: null,
        factoryTaskId: null,
        latestRunId: runId,
        prompt: 'Show metrics',
        status: 'succeeded',
        stopping: false,
        ownedByCurrentUser: true,
        replyAvailable: true,
        detail: { name: 'GenUI thread' },
      },
      chunks: [
        {
          at: { $mikka: 'date', value: '2026-12-30T00:00:01.000Z' },
          chunk: { type: 'tool-output-available', toolCallId: runId + ':t1', data: 'private-secret' },
        },
        {
          at: { $mikka: 'date', value: '2026-12-30T00:00:02.000Z' },
          chunk: { type: 'text', id: runId + ':p1', text: 'Clean **Markdown** reply.' },
        },
        {
          at: { $mikka: 'date', value: '2026-12-30T00:00:03.000Z' },
          chunk: {
            type: 'data-card',
            id: runId + ':c1',
            data: {
              version: 1,
              id: ' card-live ',
              kind: 'ui_spec',
              nodes: [{ id: 'm1', type: 'metric', label: 'Jobs', value: '1' }],
            },
          },
        },
        {
          at: { $mikka: 'date', value: '2026-12-30T00:00:04.000Z' },
          chunk: {
            type: 'data-card',
            id: runId + ':c2',
            data: {
              version: 1,
              id: 'card-live',
              kind: 'ui_spec',
              nodes: [{ id: 'm1', type: 'metric', label: 'Jobs', value: '2' }],
            },
          },
        },
        {
          at: { $mikka: 'date', value: '2026-12-30T00:00:05.000Z' },
          chunk: {
            type: 'data-card',
            id: runId + ':c3',
            data: { version: 1, id: 'bad-kind', kind: 'not_a_real_card' },
          },
        },
      ],
      chunksAppend: false,
      chunkCursor: null,
      messages: [],
      historyPage: { chain: id, before: null, count: 5, latest: null, append: false },
    })

    expect(JSON.stringify(parsed.chunks[0])).not.toContain('private-secret')
    const rows = threadMessages(parsed)
    const reply = rows.find((r) => r.from === 'coordinator')
    expect(reply?.text).toBe('Clean **Markdown** reply.')
    const cards = reply?.parts?.filter((part) => part.type === 'data-card') ?? []
    expect(cards).toHaveLength(1)
    expect(cards[0].data.id).toBe('card-live')
    const validated = parseStructuredCard(cards[0].data.raw)
    expect(validated && validated.kind === 'ui_spec' && validated.nodes[0]).toEqual({
      id: 'm1',
      type: 'metric',
      label: 'Jobs',
      value: '2',
    })
  })
})
