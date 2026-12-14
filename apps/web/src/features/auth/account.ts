import type { Account } from '@mcv/shared/account';
import { create } from 'zustand';
import { api } from '../../lib/api.ts';

/** The state of the account, shared by the score and the settings. */
export const useAccount = create<{ account: Account | null }>(() => ({ account: null }));

/** No second way to sign in if the passkeys are out of reach. False if the server offers none. */
export const useNoBackup = () => useAccount(({ account }) => account?.totp?.on === false);

export async function loadAccount(): Promise<void> {
  useAccount.setState({ account: await api<Account>('/security/account') });
}
