import { Copy, FileDown } from 'lucide-react';
import { type SubmitEvent, useState } from 'react';
import { ConfirmDialog, Dialog } from '../../components/Dialog.tsx';
import { showToast } from '../../components/toast.tsx';
import { Button, ErrorNote, TextField } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { download } from '../../lib/download.ts';
import { messageOf } from '../../lib/errors.ts';
import { useSession } from '../../lib/session.ts';
import { loadAccount } from '../auth/account.ts';
import { withStepUp } from '../auth/vault-session.ts';
import { loginSeed } from '../authenticator/totp.ts';
import { QrCode } from './QrCode.tsx';

type Codes = { backupCodes: string[] };
const LOW = 3;

/** A second way to sign in when no passkey is at hand: an app on the phone and paper codes. */
export function AuthenticatorLogin({
  on,
  backupCodesLeft,
}: {
  on: boolean;
  backupCodesLeft: number;
}) {
  const [dialog, setDialog] = useState<'setup' | 'off' | 'codes' | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const close = () => setDialog(null);
  const show = async (fresh: string[]) => {
    setCodes(fresh);
    close();
    await loadAccount().catch(() => undefined);
  };
  return (
    <section className="flex flex-col gap-4">
      <h2 className="heading-2">Authenticator app</h2>
      <p className="text-pretty text-fg-secondary">
        A way in when none of your passkeys is at hand: your master password plus a code from an app
        on your phone, or one of 10 backup codes. With a code you can’t change security settings.
      </p>
      {on ? (
        <>
          <p className={backupCodesLeft <= LOW ? 'text-warn' : ''}>
            On. {backupCodesLeft} of 10 backup codes left.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" onClick={() => setDialog('codes')}>
              New backup codes
            </Button>
            <Button variant="secondary" onClick={() => setDialog('off')}>
              Turn off
            </Button>
          </div>
        </>
      ) : (
        <Button variant="secondary" className="self-start" onClick={() => setDialog('setup')}>
          Set up an authenticator app
        </Button>
      )}
      {dialog === 'setup' && <Setup onClose={close} onDone={show} />}
      {dialog === 'codes' && (
        <ConfirmDialog
          title="Make new backup codes?"
          action="Make new codes"
          onClose={close}
          onConfirm={async () =>
            show((await withStepUp(() => api<Codes>('/auth/backup-codes', {}))).backupCodes)
          }
        >
          The codes you have now stop working.
        </ConfirmDialog>
      )}
      {dialog === 'off' && (
        <ConfirmDialog
          title="Turn off the authenticator app?"
          action="Turn off"
          onClose={close}
          onConfirm={async () => {
            await withStepUp(() => api('/auth/totp/disable', {}));
            await loadAccount();
            close();
            showToast('Authenticator app turned off');
          }}
        >
          Then only a passkey can finish a sign-in. Your backup codes stop working too.
        </ConfirmDialog>
      )}
      {codes && <BackupCodes codes={codes} onClose={() => setCodes(null)} />}
    </section>
  );
}

function Setup({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: (codes: string[]) => Promise<void>;
}) {
  const email = useSession((state) => state.info?.user.email ?? '');
  const [seed] = useState(() => loginSeed(email));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const code = (new FormData(event.currentTarget).get('code') as string).replace(/\s/g, '');
    if (!/^\d{6}$/.test(code)) return setError('Type the 6 digits the app shows.');
    setBusy(true);
    setError('');
    try {
      const { secret } = seed;
      const { backupCodes } = await withStepUp(() =>
        api<Codes>('/auth/totp/enable', { secret, code }),
      );
      await onDone(backupCodes);
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  };
  return (
    <Dialog title="Set up an authenticator app" onClose={onClose}>
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
        <p className="text-pretty text-fg-secondary">
          Scan this with an app such as Google Authenticator, Aegis or 2FAS. Don’t keep it in this
          vault: you need it to get in.
        </p>
        <QrCode text={seed.uri} label="QR code for your authenticator app" />
        <p className="small text-center text-fg-secondary">
          Can’t scan it? Type this key:{' '}
          <span className="font-mono break-all text-fg">
            {seed.secret.match(/.{4}/g)?.join(' ')}
          </span>
        </p>
        <TextField
          label="Code from the app"
          name="code"
          mono
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          className="text-center"
          required
        />
        <ErrorNote>{error}</ErrorNote>
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={busy}>
            Turn on
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function BackupCodes({ codes, onClose }: { codes: string[]; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = `MyCredVault backup codes\n${location.origin}\nEach code works once.\n\n${codes.join('\n')}\n`;
  return (
    <Dialog title="Save your backup codes" onClose={onClose}>
      <p className="text-pretty text-fg-secondary">
        Each one works once, together with your master password. They are shown only now: print them
        or write them down, and keep them apart from your phone.
      </p>
      <ul
        aria-label="Backup codes"
        className="grid gap-2 rounded-xl bg-slate-100 p-4 font-mono text-slate-900 sm:grid-cols-2"
      >
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="grid grid-cols-2 gap-3">
        <Button variant="secondary" onClick={() => download(text, 'MyCredVault backup codes.txt')}>
          <FileDown aria-hidden="true" size={18} /> Download
        </Button>
        <Button
          variant="secondary"
          onClick={() =>
            void navigator.clipboard.writeText(text).then(
              () => setCopied(true),
              () => undefined,
            )
          }
        >
          <Copy aria-hidden="true" size={18} /> {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <Button onClick={onClose}>I have saved them</Button>
    </Dialog>
  );
}
