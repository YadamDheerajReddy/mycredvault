import { create } from 'zustand';
import { usePrefs } from './prefs.ts';

/** The button whose value is on the clipboard now, so it can show the countdown. */
export const useCopied = create<{ owner: string | null }>(() => ({ owner: null }));

let timer: ReturnType<typeof setTimeout> | undefined;

export async function copySecret(value: string, owner: string | null = null): Promise<void> {
  await navigator.clipboard.writeText(value);
  clearTimeout(timer);
  timer = setTimeout(() => void clearClipboard(), usePrefs.getState().clipboardClearSec * 1000);
  useCopied.setState({ owner });
}

/**
 * Empties the clipboard if we put something there. Browsers allow this only in the
 * focused tab, so otherwise it happens when the owner comes back.
 */
export async function clearClipboard(): Promise<void> {
  if (timer === undefined) return;
  clearTimeout(timer);
  useCopied.setState({ owner: null });
  try {
    await navigator.clipboard.writeText('');
    timer = undefined;
  } catch {
    addEventListener('focus', () => void clearClipboard(), { once: true });
  }
}
