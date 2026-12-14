import { LockKeyhole } from 'lucide-react';
import { type SubmitEvent, useEffect, useState } from 'react';
import { Button, CardPage, ErrorNote, Heading, PasswordField } from '../../components/ui.tsx';
import { messageOf } from '../../lib/errors.ts';
import { type LockReason, useSession } from '../../lib/session.ts';
import { PasskeyCancelled, preload, signOut, unlock } from './vault-session.ts';

const REASON: Record<LockReason, string> = {
  manual: 'You locked it.',
  idle: 'Locked because you were away.',
  hidden: 'Locked because this tab was in the background.',
  sleep: 'Locked because this device went to sleep. You will also need your passkey.',
  reload: 'The page was reloaded, so your keys were wiped.',
};

export function LockPage() {
  const { info, lockReason } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const email = info?.user.email ?? '';

  useEffect(preload, []);

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const password = event.currentTarget.elements.namedItem('password') as HTMLInputElement;
    setBusy(true);
    setError('');
    try {
      await unlock(password.value);
    } catch (failure) {
      const noPasskey = failure instanceof PasskeyCancelled;
      setError(
        noPasskey
          ? 'Unlocking needs your passkey now. Without it, sign out and sign in with a code.'
          : messageOf(failure),
      );
      setBusy(false);
      password.value = '';
      password.focus();
    }
  };

  return (
    <CardPage backdrop={<Silhouette />}>
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
        <span
          aria-hidden="true"
          className="relative flex size-14 items-center justify-center self-center rounded-full bg-accent/12 text-xl font-semibold text-accent uppercase"
        >
          {email[0]}
          <span className="absolute -right-1 -bottom-1 flex size-6 items-center justify-center rounded-full border border-line bg-overlay motion-safe:animate-snap">
            <LockKeyhole size={13} />
          </span>
        </span>
        <Heading title="Vault locked">{REASON[lockReason]}</Heading>
        <p className="truncate text-center text-[13px] leading-5 text-fg-secondary">{email}</p>
        {/* Lets password managers pick the right entry. */}
        <input type="email" autoComplete="username" value={email} readOnly hidden />
        <PasswordField
          label="Master password"
          name="password"
          autoComplete="current-password"
          autoFocus
        />
        <ErrorNote>{error}</ErrorNote>
        <Button type="submit" busy={busy}>
          {busy ? 'Unlocking…' : 'Unlock'}
        </Button>
        <Button variant="ghost" onClick={() => void signOut()}>
          Sign out
        </Button>
      </form>
    </CardPage>
  );
}

/** The shape of a vault behind the card. Always the same: there is no real data left. */
const Silhouette = () => (
  <div
    aria-hidden="true"
    className="pointer-events-none absolute inset-0 flex gap-6 overflow-hidden p-6 opacity-50 blur-md"
  >
    {['w-56', 'w-80', 'flex-1'].map((width) => (
      <div key={width} className={`flex shrink-0 flex-col gap-4 ${width}`}>
        {Array.from({ length: 10 }, (_, i) => (
          <span key={i} className="h-12 shrink-0 rounded-lg bg-line" />
        ))}
      </div>
    ))}
  </div>
);
