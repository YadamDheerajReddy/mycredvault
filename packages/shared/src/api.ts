/** Error codes used by every endpoint (Doc 04 §7). */
export type ApiErrorCode =
  | 'VALIDATION'
  | 'UNAUTHORIZED'
  | 'STEPUP_REQUIRED'
  | 'RATE_LIMITED'
  | 'CONFLICT'
  | 'NOT_FOUND'
  | 'LOCKED'
  | 'INTERNAL';

export type ApiOk<T> = { ok: true; data: T };
export type ApiError = { ok: false; error: { code: ApiErrorCode; message: string } };
export type ApiResponse<T> = ApiOk<T> | ApiError;

export type Health = { status: 'ok' };
