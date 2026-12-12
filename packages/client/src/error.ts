export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code = '',
  ) {
    super(code || 'requestFailed')
  }
}
