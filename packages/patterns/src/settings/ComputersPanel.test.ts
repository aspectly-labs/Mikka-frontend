import { i18n } from '@mikka/i18n'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Button, Modal } from '@mikka/ui'

const queryResults = new Map<string, Record<string, unknown>>()

vi.mock('react-i18next', () => ({
  useTranslation: (ns: Parameters<typeof i18n.getFixedT>[1]) => ({
    t: i18n.getFixedT(i18n.language, ns),
    i18n,
  }),
}))

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  return {
    ...actual,
    useState: <T>(initial: T | (() => T)) => [
      typeof initial === 'function' ? (initial as () => T)() : initial,
      vi.fn(),
    ],
  }
})

vi.mock('@tanstack/react-query', () => ({
  useMutationState: () => [],
  useQuery: (opts: { queryKey: unknown[] }) => {
    const key = opts.queryKey[2] === 'agents' ? 'agents' : String(opts.queryKey[1] ?? '')
    return {
      data: undefined,
      error: null,
      isPending: false,
      isSuccess: false,
      refetch: vi.fn(),
      ...queryResults.get(key),
    }
  },
}))

import { Notice } from '../controls'
import { ComputersPanel, summarizeDeviceCapabilities } from './ComputersPanel'

type El = { type: unknown; props?: Record<string, unknown> }

function collectText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (!node || typeof node !== 'object') return ''
  if (Array.isArray(node)) return node.map(collectText).join(' ')
  const el = node as El
  if (typeof el.type === 'function') {
    if (el.type === Button || el.type === Modal) return collectText(el.props?.children)
    if (el.type === Notice) return ''
    return collectText((el.type as (p: Record<string, unknown>) => unknown)(el.props ?? {}))
  }
  return collectText(el.props?.children)
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
  queryResults.clear()
})

describe('ComputersPanel & summarizeDeviceCapabilities', () => {
  it('filters out internal mock harnesses/agents and deduplicates agents already shown under Installed', () => {
    const device = {
      id: 'd1',
      harnesses: [
        { harness: 'claude_code', installed: true },
        { harness: 'codex', installed: true },
        { harness: 'codex', installed: true },
        { harness: 'mock', installed: true },
        { harness: 'cursor', installed: false },
      ],
    }
    const agents = [
      { deviceId: 'd1', harness: 'claude_code', name: 'Claude Code' },
      { deviceId: 'd1', harness: 'codex', name: 'Codex' },
      { deviceId: 'd1', harness: 'mock', name: 'Mock' },
      { deviceId: 'd1', harness: 'codex', name: 'Device Codex' },
      { deviceId: 'd1', harness: 'codex', name: 'device codex' },
      { deviceId: 'other', harness: 'codex', name: 'Other Device Agent' },
    ]
    expect(summarizeDeviceCapabilities(device, agents)).toEqual({
      installed: ['claude_code', 'codex'],
      extraAgents: ['Device Codex'],
    })
  })

  it('omits Agents suffix when all non-mock agents match installed harnesses and renders Devices H1 header with Add device', () => {
    queryResults.set('devices', {
      isSuccess: true,
      data: [
        {
          id: 'd1',
          name: 'Build Mac',
          enabled: true,
          online: true,
          harnesses: [
            { harness: 'claude_code', installed: true },
            { harness: 'codex', installed: true },
            { harness: 'mock', installed: true },
          ],
        },
      ],
    })
    queryResults.set('agents', {
      isSuccess: true,
      data: [
        { id: 'a1', deviceId: 'd1', harness: 'claude_code', name: 'Claude Code' },
        { id: 'a2', deviceId: 'd1', harness: 'codex', name: 'Codex' },
        { id: 'a3', deviceId: 'd1', harness: 'mock', name: 'mock' },
      ],
    })

    const tree = ComputersPanel({ scope: 's1' })
    const text = collectText(tree)
    expect(text).toContain('Devices')
    expect(text).toContain('Add device')
    expect(text).toContain('Build Mac')
    expect(text).toContain('Claude Code')
    expect(text).toContain('Codex')
    expect(text).not.toMatch(/mock/i)
    expect(text).not.toContain('Agents:')
  })
})
