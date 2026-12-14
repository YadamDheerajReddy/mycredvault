import { create } from 'zustand';
import { recall, remember } from './local-store.ts';

export const THEMES = { dark: 'Dark', light: 'Light', system: 'Same as this device' };
export type Theme = keyof typeof THEMES;

/** Kept on this device and not in the vault, because the lock screen needs it too. */
export const useTheme = create<{ theme: Theme }>(() => ({ theme: 'dark' }));

const prefersLight = matchMedia('(prefers-color-scheme: light)');

function apply(): void {
  const { theme } = useTheme.getState();
  const light = theme === 'light' || (theme === 'system' && prefersLight.matches);
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', light ? '#F8FAFC' : '#070B14');
}

export function setTheme(theme: Theme): void {
  useTheme.setState({ theme });
  // Saved first, so the theme on the screen is the one a reload brings back.
  void remember('theme', theme).then(apply);
}

/** Call before the first paint. */
export async function startTheme(): Promise<void> {
  const saved = await recall('theme');
  if (saved && saved in THEMES) useTheme.setState({ theme: saved as Theme });
  apply();
  prefersLight.addEventListener('change', apply);
}
