import type { PasskeyInfo } from '@mcv/shared/auth';
import { KeyRound, Trash2 } from 'lucide-react';
import { type SubmitEvent, useEffect, useState } from 'react';
import { ConfirmDialog, Dialog } from '../../components/Dialog.tsx';
import { showToast } from '../../components/toast.tsx';
import { Button, ErrorNote, IconButton, PasswordField, TextField } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { messageOf } from '../../lib/errors.ts';
import { useSession } from '../../lib/session.ts';
import { date } from '../../lib/time.ts';
import { loadAccount, useAccount } from '../auth/account.ts';
import { NewPassword } from '../auth/NewPassword.tsx';
import { loadPasskeys, usePasskeys } from '../auth/passkeys.ts';
import {
  addPasskey,
  changePassword,
  deleteAccount,
  renewRecoveryKey,
  withStepUp,
} from '../auth/vault-session.ts';
import { AuthenticatorLogin } from './AuthenticatorLogin.tsx';
import { SettingsLayout } from './SettingsPage.tsx';

/** /app/settings/account */
export function AccountSettings() {
  const [error, setError] = useState('');
  const account = useAccount((state) => state.account);
  useEffect(() => {
    Promise.all([loadPasskeys(), loadAccount()]).catch((failure: unknown) =>
      setError(messageOf(failure)),
    );
  }, []);
  return (
    <SettingsLayout>
      <ErrorNote>{error}</ErrorNote>
      <MasterPassword changedAt={account?.passwordChangedAt} />
      <Passkeys />
      {account?.totp && <AuthenticatorLogin {...account.totp} />}
      <RecoveryKey savedAt={account?.recoveryKitConfirmedAt} />
      {account && <Alerts on={account.emailAlerts} />}
      <DangerZone />
    </SettingsLayout>
  );
}

function MasterPassword({ changedAt }: { changedAt: number | undefined }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="flex flex-col gap-4">
      <h2 className="heading-2">Master password</h2>
      {changedAt && <p className="text-fg-secondary">Set on {date.format(changedAt)}.</p>}
      <Button variant="secondary" className="self-start" onClick={() => setOpen(true)}>
        Change master password
      </Button>
      {open && <PasswordDialog onClose={() => setOpen(false)} />}
    </section>
  );
}

function PasswordDialog({ onClose }: { onClose: () => void }) {
  const email = useSession((state) => state.info?.user.email ?? '');
  const [valid, setValid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const next = data.get('password') as string;
    if (next !== data.get('confirm')) return setError("The two new passwords don't match.");
    setBusy(true);
    setError('');
    try {
      await changePassword(data.get('current') as string, next);
      await loadAccount().catch(() => undefined);
      onClose();
      showToast('Master password changed. Other devices are signed out.');
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  };

  return (
    <Dialog title="Change your master password" onClose={() => !busy && onClose()}>
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
        <input type="email" autoComplete="username" value={email} readOnly hidden />
        <PasswordField
          label="Current master password"
          name="current"
          autoComplete="current-password"
          autoFocus
        />
        <NewPassword label="New master password" getEmail={() => email} onValid={setValid} />
        <p className="small text-pretty text-fg-secondary">
          Your Recovery Key and your passkeys stay the same. Every other device is signed out.
        </p>
        <ErrorNote>{error}</ErrorNote>
        <div className="flex justify-end gap-3">
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={busy} disabled={!valid}>
            {busy ? 'Changing…' : 'Change password'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function Passkeys() {
  const passkeys = usePasskeys((state) => state.passkeys);
  const [removing, setRemoving] = useState<PasskeyInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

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
    <section className="flex flex-col gap-4">
      <h2 className="heading-2">Passkeys</h2>
      <p className="text-pretty text-fg-secondary">
        You need one of these, plus your master password, to sign in. Keep at least two on different
        devices, such as this computer and your phone.
      </p>
      <ul className="card divide-y divide-line">
        {passkeys?.map((passkey) => {
          const { id, name, synced, createdAt, lastUsedAt } = passkey;
          return (
            <li key={id} className="flex items-center gap-3 py-3 pr-2 pl-4">
              <KeyRound aria-hidden="true" size={18} className="shrink-0 text-accent" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{name}</p>
                <p className="small text-fg-secondary">
                  {synced ? 'Synced between your devices' : 'Only on one device'} · Added{' '}
                  {date.format(createdAt)} ·{' '}
                  {lastUsedAt ? `Last used ${date.format(lastUsedAt)}` : 'Not used yet'}
                </p>
              </div>
              {passkeys.length > 1 && (
                <IconButton label={`Remove ${name}`} onClick={() => setRemoving(passkey)}>
                  <Trash2 aria-hidden="true" size={18} />
                </IconButton>
              )}
            </li>
          );
        })}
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
        <Button type="submit" busy={busy} variant="secondary" className="self-start">
          Add a passkey
        </Button>
        <p className="small text-fg-secondary">
          You confirm with a passkey you already have, then create the new one. To use your phone,
          choose “phone or tablet” in the browser’s window and scan the code.
        </p>
      </form>
      {removing && (
        <ConfirmDialog
          title={`Remove “${removing.name}”?`}
          action="Remove passkey"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await withStepUp(() => api(`/auth/passkeys/${removing.id}`, undefined, 'DELETE'));
            setRemoving(null);
            await loadPasskeys();
            showToast('Passkey removed');
          }}
        >
          It can’t be used to sign in any more. You confirm with a passkey first. Delete it from the
          device itself too.
        </ConfirmDialog>
      )}
    </section>
  );
}

function RecoveryKey({ savedAt }: { savedAt: number | null | undefined }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="flex flex-col gap-4">
      <h2 className="heading-2">Recovery Key</h2>
      <p className="text-pretty text-fg-secondary">
        {savedAt && `Saved on ${date.format(savedAt)}. `}It can’t be shown again. If you lost it, or
        someone may have seen it, make a new one.
      </p>
      <Button variant="secondary" className="self-start" onClick={() => setOpen(true)}>
        Make a new Recovery Key
      </Button>
      {open && (
        <ConfirmDialog
          title="Make a new Recovery Key?"
          action="Make a new key"
          onClose={() => setOpen(false)}
          onConfirm={renewRecoveryKey}
        >
          The one you have stops working at once. You need to save the new one before you can go on,
          so have paper or a printer ready.
        </ConfirmDialog>
      )}
    </section>
  );
}

function Alerts({ on }: { on: boolean | null }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError('');
    try {
      await withStepUp(action);
      await loadAccount();
      showToast(done);
    } catch (failure) {
      setError(messageOf(failure));
    }
    setBusy(false);
  };
  return (
    <section className="flex flex-col gap-4">
      <h2 className="heading-2">Email alerts</h2>
      <p className="text-pretty text-fg-secondary">
        {on === null
          ? 'Not set up on this server. The activity log shows the same events.'
          : 'An email when someone signs in from a new device or tries to, and when your password, passkeys or Recovery Key change.'}
      </p>
      {on !== null && (
        <div className="flex flex-wrap gap-3">
          <Button
            variant="secondary"
            busy={busy}
            onClick={() =>
              void run(
                () => api('/settings', { key: 'email_alerts', value: !on }, 'PUT'),
                on ? 'Email alerts are off' : 'Email alerts are on',
              )
            }
          >
            {on ? 'Turn off' : 'Turn on'}
          </Button>
          {on && (
            <Button
              variant="secondary"
              busy={busy}
              onClick={() => void run(() => api('/settings/test-alert', {}), 'Test email sent')}
            >
              Send a test email
            </Button>
          )}
        </div>
      )}
      <ErrorNote>{error}</ErrorNote>
    </section>
  );
}

const PHRASE = 'DELETE MY VAULT';

function DangerZone() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const typed = new FormData(event.currentTarget).get('phrase');
    if (typed !== PHRASE) return setError(`Type ${PHRASE}, in capital letters.`);
    setBusy(true);
    setError('');
    try {
      await deleteAccount();
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  };
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-danger p-5">
      <h2 className="heading-2">Danger zone</h2>
      <p className="text-pretty text-fg-secondary">
        Delete everything on the server: all items, files, passkeys and the activity log. Export
        your vault first if you want to keep anything.
      </p>
      <Button variant="danger" className="self-start" onClick={() => setOpen(true)}>
        Delete all data
      </Button>
      {open && (
        <Dialog title="Delete your vault for good?" onClose={() => !busy && setOpen(false)}>
          <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
            <p className="text-pretty text-fg-secondary">
              There is no way back, not even with your Recovery Key. To use MyCredVault again, you
              need the setup link.
            </p>
            <TextField
              label={`Type ${PHRASE} to confirm`}
              name="phrase"
              autoComplete="off"
              spellCheck={false}
              autoFocus
              required
            />
            <ErrorNote>{error}</ErrorNote>
            <div className="flex justify-end gap-3">
              <Button variant="secondary" disabled={busy} onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="danger" busy={busy}>
                Delete everything
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </section>
  );
}
