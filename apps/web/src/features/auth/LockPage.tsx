import { type SubmitEvent, useEffect, useState } from 'react';
import { Button, CardPage, ErrorNote, Heading, PasswordField } from '../../components/ui.tsx';
import { messageOf } from '../../lib/errors.ts';
import { type LockReason, useSession } from '../../lib/session.ts';
import { preload, signOut, unlock } from './vault-session.ts';

const REASON: Record<LockReason, string> = {
  manual: 'You locked it.',
  idle: 'Locked after 5 minutes of inactivity.',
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
      setError(messageOf(failure));
      setBusy(false);
      password.value = '';
      password.focus();
    }
  };

  return (
    <CardPage>
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
        <span
          aria-hidden="true"
          className="flex size-14 items-center justify-center self-center rounded-full bg-accent/12 text-xl font-semibold text-accent uppercase"
        >
          {email[0]}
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
