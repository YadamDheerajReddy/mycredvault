import type { Prefs } from '@mcv/shared/vault';
import { create } from 'zustand';

export const DEFAULT_PREFS: Prefs = { autoLockMin: 5, hiddenLockSec: 60, clipboardClearSec: 20 };

/** Filled by features/vault/store.ts while the vault is open. */
export const usePrefs = create<Prefs>(() => DEFAULT_PREFS);
