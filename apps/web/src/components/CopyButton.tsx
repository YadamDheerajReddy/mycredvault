import { Check, Copy, type LucideIcon } from 'lucide-react';
import { useId } from 'react';
import { copySecret, useCopied } from '../lib/clipboard.ts';
import { messageOf } from '../lib/errors.ts';
import { usePrefs } from '../lib/prefs.ts';
import { showToast } from './toast.tsx';
import { IconButton } from './ui.tsx';

/** Copies a value and says when it will be cleared. Shown by a toast, which is read aloud. */
export async function copyAndTell(value: string, owner?: string): Promise<void> {
  try {
    await copySecret(value, owner);
    showToast(`Copied. Clears in ${usePrefs.getState().clipboardClearSec} seconds.`);
  } catch (failure) {
    showToast(messageOf(failure));
  }
}

/** The ring must empty as fast as the timer runs. The CSP forbids a style attribute. */
export const CLIPBOARD_SECONDS = {
  10: '10 seconds',
  20: '20 seconds',
  30: '30 seconds',
  60: '1 minute',
};
const DRAIN: Record<number, string> = {
  10: '[animation-duration:10s]',
  20: '[animation-duration:20s]',
  30: '[animation-duration:30s]',
  60: '[animation-duration:60s]',
};

type Props = { label: string; value: string; icon?: LucideIcon; className?: string };

/** Turns into a check mark with a ring that empties until the clipboard is cleared. */
export function CopyButton({ label, value, icon: Icon = Copy, className }: Props) {
  const id = useId();
  const copied = useCopied(({ owner }) => owner === id);
  const seconds = usePrefs((prefs) => prefs.clipboardClearSec);
  return (
    <IconButton label={label} className={className} onClick={() => void copyAndTell(value, id)}>
      {copied ? (
        <span className="relative flex items-center justify-center text-accent">
          <svg viewBox="0 0 36 36" aria-hidden="true" className="absolute size-8 -rotate-90">
            <circle
              cx="18"
              cy="18"
              r="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              pathLength="100"
              strokeDasharray="100"
              className={`animate-drain ${DRAIN[seconds] ?? ''}`}
            />
          </svg>
          <Check aria-hidden="true" size={16} className="motion-safe:animate-rise" />
        </span>
      ) : (
        <Icon aria-hidden="true" size={18} />
      )}
    </IconButton>
  );
}
