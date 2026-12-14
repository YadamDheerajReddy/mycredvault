import type { PasskeyInfo } from '@mcv/shared/auth';
import { create } from 'zustand';
import { listPasskeys } from './vault-session.ts';

/** The owner's passkeys, shared by the banner, the score and the settings. */
export const usePasskeys = create<{ passkeys: PasskeyInfo[] | null }>(() => ({ passkeys: null }));
export const useOnlyPasskey = () => usePasskeys(({ passkeys }) => passkeys?.length === 1);

export async function loadPasskeys(): Promise<void> {
  usePasskeys.setState({ passkeys: await listPasskeys() });
}
