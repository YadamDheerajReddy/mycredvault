import type { ApiErrorCode } from '@mcv/shared';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

/** An error that is safe to show to the caller. Anything else becomes INTERNAL. */
export class ApiFault extends Error {
  readonly code: ApiErrorCode;
  readonly status: ContentfulStatusCode;

  constructor(code: ApiErrorCode, status: ContentfulStatusCode, message: string) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/** One message for every sign-in failure, so it never reveals which part was wrong. */
export const badCredentials = () =>
  new ApiFault('UNAUTHORIZED', 401, 'Email or password is incorrect.');
export const expired = () =>
  new ApiFault('UNAUTHORIZED', 401, 'That took too long. Please sign in again.');
export const invalid = () => new ApiFault('VALIDATION', 400, 'The request is not valid.');
export const wrongType = () => new ApiFault('VALIDATION', 415, 'The request is not valid.');
export const signedOut = () => new ApiFault('UNAUTHORIZED', 401, 'Please sign in.');
export const forbidden = () => new ApiFault('UNAUTHORIZED', 403, 'This request is not allowed.');
export const needsStepup = () => new ApiFault('STEPUP_REQUIRED', 403, "Confirm it's you first.");
export const conflict = () =>
  new ApiFault('CONFLICT', 409, 'Your vault was changed on another device.');
export const setupClosed = () => new ApiFault('NOT_FOUND', 404, 'Setup is closed.');
export const badPasskey = () =>
  new ApiFault('UNAUTHORIZED', 401, "We couldn't verify that passkey. Try again.");
export const badCode = () =>
  new ApiFault('UNAUTHORIZED', 401, "That code isn't right. Codes work only once.");
export const badRecovery = () =>
  new ApiFault('UNAUTHORIZED', 401, 'Email or Recovery Key is incorrect.');
export const notFound = (message: string) => new ApiFault('NOT_FOUND', 404, message);
export const tooMany = (retryMs: number, code: 'RATE_LIMITED' | 'LOCKED' = 'RATE_LIMITED') => {
  const minutes = Math.max(1, Math.ceil(retryMs / 60_000));
  const unit = minutes === 1 ? 'minute' : 'minutes';
  return new ApiFault(code, 429, `Too many attempts. Try again in ${minutes} ${unit}.`);
};
