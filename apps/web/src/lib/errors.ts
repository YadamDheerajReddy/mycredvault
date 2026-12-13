import { ApiFailure } from './api.ts';

/** Text for the screen. Only errors we wrote ourselves are shown as they are. */
export function messageOf(error: unknown): string {
  const ours = error instanceof ApiFailure || (error as Error).name === 'PasskeyCancelled';
  return ours ? (error as Error).message : 'Something went wrong. Try again.';
}
