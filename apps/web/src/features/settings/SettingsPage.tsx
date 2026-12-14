import type { PasskeyInfo } from '@mcv/shared/auth';
import { KeyRound } from 'lucide-react';
import { type SubmitEvent, useCallback, useEffect, useState } from 'react';
import { showToast } from '../../components/toast.tsx';
import { Button, ErrorNote, TextField } from '../../components/ui.tsx';
import { messageOf } from '../../lib/errors.ts';
import { addPasskey, listPasskeys } from '../auth/vault-session.ts';

const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' });

/** /app/settings. The other settings arrive in Phase 5. */
export function SettingsPage() {
  const [passkeys, setPasskeys] = useState<PasskeyInfo[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(
    () => listPasskeys().then(setPasskeys, (failure: unknown) => setError(messageOf(failure))),
    [],
  );
  useEffect(() => void load(), [load]);

  const add = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError('');
    try {
      await addPasskey((new FormData(form).get('name') as string).trim());
      form.reset();
      await load();
      showToast('Passkey added');
    } catch (failure) {
      setError(messageOf(failure));
    }
    setBusy(false);
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-5 sm:p-8">
      <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
      <section className="flex flex-col gap-4">
        <h2 className="font-semibold">Passkeys</h2>
        <p className="text-pretty text-fg-secondary">
          You need one of these, plus your master password, to sign in. Keep at least two on
          different devices, such as this computer and your phone.
        </p>
        <ul className="divide-y divide-line rounded-xl border border-line bg-raised">
          {passkeys.map(({ id, name, synced, createdAt, lastUsedAt }) => (
            <li key={id} className="flex items-center gap-3 px-4 py-3">
              <KeyRound aria-hidden="true" size={18} className="shrink-0 text-accent" />
              <div className="min-w-0">
                <p className="truncate font-medium">{name}</p>
                <p className="text-[13px] leading-5 text-fg-secondary">
                  {synced ? 'Synced between your devices' : 'Only on one device'} · Added{' '}
                  {date.format(createdAt)} ·{' '}
                  {lastUsedAt ? `Last used ${date.format(lastUsedAt)}` : 'Not used yet'}
                </p>
              </div>
            </li>
          ))}
        </ul>
        <form onSubmit={(event) => void add(event)} className="flex flex-col gap-4">
          <TextField
            label="Name for the new passkey"
            name="name"
            placeholder="My phone"
            maxLength={50}
            autoComplete="off"
            required
          />
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" busy={busy} className="self-start">
            Add a passkey
          </Button>
          <p className="text-[13px] leading-5 text-fg-secondary">
            You confirm with a passkey you already have, then create the new one. To use your phone,
            choose “phone or tablet” in the browser’s window and scan the code.
          </p>
        </form>
      </section>
    </div>
  );
}
