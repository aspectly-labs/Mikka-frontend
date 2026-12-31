export const apiKeyPresets = ['anthropic', 'openai', 'deepseek', 'kimi'] as const
export const apiKeyProtocols = ['anthropic', 'openai', 'openai_responses', 'gemini'] as const

export function isSafeHttpsUrl(raw: string | null | undefined): raw is string {
  if (!raw) return false
  const url = URL.parse(raw)
  return Boolean(url && url.protocol === 'https:' && !url.username && !url.password)
}
