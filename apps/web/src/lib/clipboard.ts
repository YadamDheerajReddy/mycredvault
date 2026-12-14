export const CLEAR_AFTER_SECONDS = 20;

let timer: ReturnType<typeof setTimeout> | undefined;

export async function copySecret(value: string): Promise<void> {
  await navigator.clipboard.writeText(value);
  clearTimeout(timer);
  timer = setTimeout(() => void clearClipboard(), CLEAR_AFTER_SECONDS * 1000);
}

/**
 * Empties the clipboard if we put something there. Browsers allow this only in the
 * focused tab, so otherwise it happens when the owner comes back.
 */
export async function clearClipboard(): Promise<void> {
  if (timer === undefined) return;
  clearTimeout(timer);
  try {
    await navigator.clipboard.writeText('');
    timer = undefined;
  } catch {
    addEventListener('focus', () => void clearClipboard(), { once: true });
  }
}
