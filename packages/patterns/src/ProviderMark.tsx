import type { Models } from '@mikka/client'
import { Cpu } from 'lucide-react'
import { Logo } from './controls'

// Static artwork only. Sources, modifications and licenses are in packages/ui/notices/LICENSE.marks.txt.
const marks = {
  claude_code: 'claudecode-color',
  codex: 'codex-color',
  cursor: 'cursor',
  claude: 'claude-color',
  anthropic: 'anthropic',
  openai: 'openai',
  gemini: 'gemini-color',
  google: 'google-color',
  deepseek: 'deepseek-color',
  kimi: 'kimi',
  github: 'github',
  linear: 'linear',
  slack: 'slack',
  gmail: 'gmail',
  notion: 'notion',
}

const monochrome = new Set(['cursor', 'anthropic', 'openai', 'kimi', 'github', 'linear', 'gmail', 'notion'])
export type ProviderBrand = keyof typeof marks | 'mikka' | 'neutral'
export type AgentBrandMarkProps = { brand: ProviderBrand; size?: 'sm' | 'md' }

export function AgentBrandMark({ brand, size = 'sm' }: AgentBrandMarkProps) {
  if (brand === 'mikka') return <Logo />
  if (brand === 'neutral')
    return (
      <span
        aria-hidden="true"
        data-slot="provider-mark"
        data-provider={brand}
        data-size={size}
        className="provider-mark"
      >
        <Cpu />
      </span>
    )
  // Separate image documents keep gradient references local even in long transcripts.
  return (
    <img
      aria-hidden="true"
      alt=""
      data-slot="provider-mark"
      data-provider={brand}
      data-size={size}
      data-monochrome={monochrome.has(brand) || undefined}
      className="provider-mark"
      src={new URL(`../marks/${marks[brand]}.svg?no-inline`, import.meta.url).href}
    />
  )
}

export function harnessBrand(harness?: string | null): ProviderBrand {
  return harness === 'claude_code' || harness === 'codex' || harness === 'cursor' ? harness : 'neutral'
}

export const agentLabel = (id: string) =>
  id === 'claude_code' ? 'Claude Code' : id === 'codex' ? 'Codex' : id === 'cursor' ? 'Cursor' : id

export const executionAgents = ['codex', 'claude_code'].map((id) => ({
  id,
  label: agentLabel(id),
  icon: <AgentBrandMark brand={harnessBrand(id)} />,
}))

export function HarnessLabel({ harness }: { harness: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <AgentBrandMark brand={harnessBrand(harness)} />
      {agentLabel(harness)}
    </span>
  )
}

export const serviceNames = {
  github: 'GitHub',
  linear: 'Linear',
  slack: 'Slack',
  gmail: 'Gmail',
  notion: 'Notion',
}

export function providerBrand(provider: string): ProviderBrand {
  switch (provider) {
    case 'claude':
    case 'codex':
    case 'anthropic':
    case 'openai':
    case 'deepseek':
    case 'kimi':
    case 'gemini':
    case 'google':
      return provider
    default:
      return 'neutral'
  }
}

type ModelIdentity = Pick<Models['groups'][number]['options'][number], 'modelId' | 'provider' | 'route'>

export function modelBrand({ provider, modelId, route }: ModelIdentity): ProviderBrand {
  if (route?.source === 'subscription') return providerBrand(route.service ?? provider)
  // Only Mikka's hosted catalogue guarantees vendor/model IDs. BYOK names and IDs can be arbitrary.
  if (provider !== 'mikka') return providerBrand(provider)
  const [vendor, model] = modelId.split('/')
  if (!model) return 'neutral'
  if (vendor === 'google' && model.startsWith('gemini-')) return 'gemini'
  return providerBrand(vendor === 'moonshotai' ? 'kimi' : vendor)
}
