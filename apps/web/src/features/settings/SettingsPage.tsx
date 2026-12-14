import { KeyRound } from 'lucide-react';
import { type SubmitEvent, useEffect, useState } from 'react';
import { showToast } from '../../components/toast.tsx';
import { Button, Choice, ErrorNote, Keys, TextField } from '../../components/ui.tsx';
import { messageOf } from '../../lib/errors.ts';
import { setTheme, THEMES, useTheme } from '../../lib/theme.ts';
import { loadPasskeys, usePasskeys } from '../auth/passkeys.ts';
import { addPasskey } from '../auth/vault-session.ts';

const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' });

const SHORTCUTS: [keys: string, text: string][] = [
  ['Ctrl K', 'Search everything, or run a command'],
  ['/', 'Search the list'],
  ['N', 'New item'],
  ['E', 'Edit the open item'],
  ['Esc', 'Close the open item'],
  ['↑ ↓', 'Move through the list'],
  ['Ctrl C', 'Copy the password of the selected row'],
  ['Ctrl B', 'Copy the username of the selected row'],
  ['L', 'Lock the vault'],
];

/** /app/settings. The other settings arrive in Phase 5. */
export function SettingsPage() {
  const passkeys = usePasskeys((state) => state.passkeys);
  const theme = useTheme((state) => state.theme);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    loadPasskeys().catch((failure: unknown) => setError(messageOf(failure)));
  }, []);

  const add = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError('');
    try {
      await addPasskey((new FormData(form).get('name') as string).trim());
      form.reset();
      await loadPasskeys();
      showToast('Passkey added');
    } catch (failure) {
      setError(messageOf(failure));
    }
    setBusy(false);
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-10 p-5 sm:p-8">
      <h1 className="heading-1">Settings</h1>
      <section className="flex flex-col gap-4">
        <h2 className="heading-2">Appearance</h2>
        <Choice label="Theme" options={THEMES} value={theme} onChange={setTheme} />
        <p className="small text-fg-secondary">Saved on this device only.</p>
      </section>
      <section className="flex flex-col gap-4">
        <h2 className="heading-2">Passkeys</h2>
        <p className="text-pretty text-fg-secondary">
          You need one of these, plus your master password, to sign in. Keep at least two on
          different devices, such as this computer and your phone.
        </p>
        <ul className="card divide-y divide-line">
          {passkeys?.map(({ id, name, synced, createdAt, lastUsedAt }) => (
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
      <section className="flex flex-col gap-4 max-md:hidden">
        <h2 className="heading-2">Keyboard shortcuts</h2>
        <dl className="card divide-y divide-line">
          {SHORTCUTS.map(([keys, text]) => (
            <div key={keys} className="flex items-center justify-between gap-4 px-4 py-2.5">
              <dt className="text-fg-secondary">{text}</dt>
              <dd className="shrink-0">
                <Keys keys={keys} />
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
