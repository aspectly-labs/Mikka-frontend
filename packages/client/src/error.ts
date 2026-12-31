const billingMessages = {
  points_exhausted: 'Not enough Mikka credits. Check billing.',
  free_allowance_used: 'Not enough Mikka credits. Check billing.',
  usage_budget_exhausted: 'This exceeds the spending limit. Check your budget.',
  billing_authorization_revoked: 'Billing authorization was revoked. Contact an administrator.',
  billing_scope_missing: 'Unable to verify the billing account. Contact an administrator.',
  billing_owner_missing: 'The billing account has no owner. Contact an administrator.',
  usage_cost_unavailable: 'Pricing is unavailable. Try again later.',
  platform_paused: 'Mikka billing is temporarily unavailable. Try again later.',
  usage_in_progress: 'A charge is being confirmed. Try again later.',
  usage_concurrency_limit: 'Too many requests. Try again later.',
  verification_required: 'Verify the billing account to continue.',
  cloud_machine_unfunded: 'Machine time could not be renewed. Check billing.',
} as const

export function billingRefusalCode(code?: string) {
  return code && Object.hasOwn(billingMessages, code) ? (code as keyof typeof billingMessages) : undefined
}

// Stored turn errors may include a wrapper and a request reference. Never
// interpolate raw diagnostics into the translated message.
export function billingRefusalKey(value?: string | null) {
  const code = billingRefusalCode(
    value
      ?.trim()
      .replace(/^(?:Error|PaidResourceError|FatalError): /, '')
      .replace(/ · ref [A-Za-z0-9_-]{1,128}$/, ''),
  )
  return code ? billingMessages[code] : undefined
}

export class ApiError extends Error {
  static isSessionExpired(error: unknown) {
    return error instanceof ApiError && error.status === 401 && !error.sessionActive
  }

  constructor(
    public readonly status: number,
    public readonly code = '',
    public readonly requestId = '',
    public readonly serverMessage = '',
    public readonly sessionActive = false,
    public readonly sourceCode = '',
    public readonly detail = '',
  ) {
    super(code || 'requestFailed')
  }
}

export function isUpgradeRequired(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    (error.status === 426 || error.code === 'update_required' || error.code === 'hosted_api_upgrade_required')
  )
}
