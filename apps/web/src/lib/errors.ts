import { ApiFailure } from './api.ts';

/** Text for the screen. Only errors we wrote ourselves are shown as they are. */
export function messageOf(error: unknown): string {
  const ours =
    error instanceof ApiFailure ||
    ['PasskeyCancelled', 'InvalidForm'].includes((error as Error).name);
  return ours ? (error as Error).message : 'Something went wrong. Try again.';
}
