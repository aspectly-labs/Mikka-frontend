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
