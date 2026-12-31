import type { Bot, Environment } from '@mikka/client'

const REPO_KEY_RE = /^v2\/github\.com\/[a-z0-9-]{1,39}\/[a-z0-9._-]{1,100}$/
const REPO_FULL_NAME_RE = /^[a-z0-9-]{1,39}\/[a-z0-9._-]{1,100}$/i
export const GITHUB_LOGIN_RE = /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/i

export type ConfigFieldSpec = {
  key: string
  label: string
  kind: 'string' | 'number' | 'boolean' | 'enum' | 'array'
  options?: string[]
  required: boolean
}

// Keep the selected Bot and its environment together, including across a live list refresh.
export function automationTarget(
  bots: Bot[],
  environments: Environment[],
  selected?: Bot,
  override?: string,
) {
  const bot =
    selected &&
    bots.find((b) => b.id === selected.id && (b.environmentId ?? null) === (selected.environmentId ?? null))
  const environmentId = bot?.environmentId ?? override
  return { bot, environmentId, available: !environmentId || environments.some((e) => e.id === environmentId) }
}

export function supportsPullAuthors(event: string): boolean {
  return (
    event.startsWith('pull_request_') ||
    event === 'draft_opened' ||
    event === 'review_submitted' ||
    event === 'review_comment'
  )
}

export function humanizeSlug(slug: string, stripPrefix?: string): string {
  const prefix = stripPrefix?.trim().toLowerCase() ?? ''
  const tokens = slug
    .trim()
    .split('_')
    .map((t) => t.toLowerCase())
    .filter(Boolean)
  const filtered = prefix ? tokens.filter((t) => t !== prefix) : tokens
  const words = filtered.length ? filtered : tokens
  const spaced = words.join(' ')
  return spaced ? spaced[0].toUpperCase() + spaced.slice(1) : slug
}

export function toGithubRepositoryKey(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase()
  if (REPO_KEY_RE.test(trimmed)) return trimmed
  return REPO_FULL_NAME_RE.test(trimmed) ? 'v2/github.com/' + trimmed : null
}

export function formatGithubRepository(key: string): string {
  return key.startsWith('v2/github.com/') ? key.slice('v2/github.com/'.length) : key
}

const pad2 = (n: number) => String(n).padStart(2, '0')

export const splitCsv = (raw: string) =>
  raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

export const parseGithubLogins = (raw: string) =>
  splitCsv(raw)
    .map((s) => s.replace(/^@+/, ''))
    .filter(Boolean)

export function parseIntInRange(raw: string, min: number, max: number, emptyDefault?: number): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return emptyDefault ?? null
  if (!/^\d+$/.test(trimmed)) return null
  const value = Number(trimmed)
  return Number.isSafeInteger(value) && value >= min && value <= max ? value : null
}

export function futureIntervalStart(minutes: number, nowMs = Date.now()): string {
  const safeMinutes = Number.isFinite(minutes) && minutes >= 1 ? Math.floor(minutes) : 60
  return new Date(nowMs + safeMinutes * 60_000).toISOString()
}

export function resolveIntervalStart(
  currentStart: string,
  minutes: number,
  preservedStart?: string,
  refresh = false,
  nowMs = Date.now(),
): string {
  if (preservedStart && currentStart === preservedStart) return preservedStart
  if (!refresh && currentStart) {
    const parsed = Date.parse(currentStart)
    if (Number.isFinite(parsed) && parsed > nowMs) return currentStart
  }
  return futureIntervalStart(minutes, nowMs)
}

export function isoToDatetimeLocal(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

export function datetimeLocalToIso(local: string): string | null {
  const trimmed = local.trim()
  if (!trimmed) return null
  const date = new Date(trimmed)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

export function extractTriggerConfigFields(config: Record<string, unknown>): ConfigFieldSpec[] {
  const props = config.properties
  if (!props || typeof props !== 'object' || Array.isArray(props)) return []
  const req = new Set(
    Array.isArray(config.required) ? config.required.filter((x) => typeof x === 'string') : [],
  )
  const fields: ConfigFieldSpec[] = []
  for (const [key, raw] of Object.entries(props as Record<string, unknown>)) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const s = raw as Record<string, unknown>
    const label = typeof s.title === 'string' && s.title.trim() ? s.title : humanizeSlug(key)
    const opts = Array.isArray(s.enum) ? s.enum.filter((v): v is string => typeof v === 'string') : []
    const type = typeof s.type === 'string' ? s.type : 'string'
    const kind: ConfigFieldSpec['kind'] = opts.length
      ? 'enum'
      : type === 'boolean'
        ? 'boolean'
        : type === 'number' || type === 'integer'
          ? 'number'
          : type === 'array'
            ? 'array'
            : 'string'
    fields.push({ key, label, kind, ...(opts.length ? { options: opts } : {}), required: req.has(key) })
  }
  return fields
}

export function sameDefinitionValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((v, i) => sameDefinitionValue(v, b[i]))
    )
  }
  const aEntries = Object.entries(a as Record<string, unknown>).filter(([, v]) => v !== undefined)
  const bMap = b as Record<string, unknown>
  const bKeys = Object.keys(bMap).filter((k) => bMap[k] !== undefined)
  return (
    aEntries.length === bKeys.length &&
    aEntries.every(([k, v]) => Object.hasOwn(bMap, k) && sameDefinitionValue(v, bMap[k]))
  )
}
