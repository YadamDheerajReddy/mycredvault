import { usePrefs } from '../../lib/prefs.ts';
import { keepAlive, lock } from './vault-session.ts';

const MINUTE = 60_000;
const SLEEP_GAP_MS = 2 * MINUTE;
const KEEP_ALIVE_MS = 5 * MINUTE;
const ACTIVITY = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const;

let lastActivity = 0;
const idleMs = () => usePrefs.getState().autoLockMin * MINUTE;

/** Time left before the vault locks by itself, if nothing happens until then. */
export const msUntilLock = () => Math.max(0, lastActivity + idleMs() - Date.now());

/**
 * Locks after some idle minutes, some time in a hidden tab (both are settings), or when
 * the computer was asleep. Run it only while unlocked. Returns a function that stops it.
 */
export function startAutoLock(): () => void {
  lastActivity = Date.now();
  let lastTick = Date.now();
  let lastKeepAlive = Date.now();
  let hiddenAt = document.hidden ? Date.now() : null;

  const check = () => {
    const now = Date.now();
    // Timers stop while the computer sleeps, so a long gap means it did.
    if (now - lastTick > SLEEP_GAP_MS) return lock('sleep');
    lastTick = now;
    if (hiddenAt !== null && now - hiddenAt >= usePrefs.getState().hiddenLockSec * 1000)
      return lock('hidden');
    if (now - lastActivity > idleMs()) return lock('idle');
    // The server ends sessions after 15 quiet minutes; reading is not quiet.
    if (now - lastKeepAlive > KEEP_ALIVE_MS) {
      lastKeepAlive = now;
      void keepAlive();
    }
  };
  const onActivity = () => {
    lastActivity = Date.now();
  };
  const onVisibility = () => {
    check(); // before anything is shown again
    hiddenAt = document.hidden ? Date.now() : null;
    check(); // the setting may be to lock at once
  };

  const timer = setInterval(check, 1000);
  for (const event of ACTIVITY) addEventListener(event, onActivity, { passive: true });
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    clearInterval(timer);
    for (const event of ACTIVITY) removeEventListener(event, onActivity);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
