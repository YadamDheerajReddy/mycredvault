import type { SessionInfo } from '@mcv/shared/auth';
import { create } from 'zustand';

export type LockReason = 'manual' | 'idle' | 'hidden' | 'sleep' | 'reload';

/** What the screens need to know. Never holds keys, passwords or vault data. */
type State = {
  phase: 'loading' | 'anonymous' | 'locked' | 'unlocked';
  info: SessionInfo | null;
  lockReason: LockReason;
  /** Shown once on the sign-in screen. */
  notice: string | null;
};

export const useSession = create<State>(() => ({
  phase: 'loading',
  info: null,
  lockReason: 'reload',
  notice: null,
}));
