import { FingerprintPattern } from 'lucide-react';
import { type SubmitEvent, useEffect, useRef, useState } from 'react';
import {
  Button,
  CardPage,
  ErrorNote,
  Heading,
  PasswordField,
  TextField,
} from '../../components/ui.tsx';
import { messageOf } from '../../lib/errors.ts';
import { recall } from '../../lib/local-store.ts';
import { useSession } from '../../lib/session.ts';
import { Turnstile } from './Turnstile.tsx';
import { finishSignIn, preload, startSignIn } from './vault-session.ts';

const PRELOAD_AFTER_MS = 500;

export function LoginPage() {
  const [step, setStep] = useState<'password' | 'passkey'>('password');
  return (
    <CardPage>
      {step === 'password' ? (
        <PasswordStep onDone={() => setStep('passkey')} />
      ) : (
        <PasskeyStep onRestart={() => setStep('password')} />
      )}
    </CardPage>
  );
}

function PasswordStep({ onDone }: { onDone: () => void }) {
  const notice = useSession((state) => state.notice);
  const [email, setEmail] = useState<string>();
  const [token, setToken] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    void recall('email').then((known) => setEmail(known ?? ''));
    // First the form, then the large encryption code, long before anyone has typed a password.
    const timer = setTimeout(preload, PRELOAD_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  if (email === undefined) return null;

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    if (!token) return;
    setBusy(true);
    setError('');
    try {
      await startSignIn(data.get('email') as string, data.get('password') as string, token);
      onDone();
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
      setToken(null);
      setAttempt(attempt + 1);
      const password = form.elements.namedItem('password') as HTMLInputElement;
      password.value = '';
      password.focus();
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
      <img src="/favicon.svg" alt="" width={44} height={44} className="self-center" />
      <Heading title="Open your vault" />
      {notice && !error && (
        <p role="status" className="text-center text-fg-secondary">
          {notice}
        </p>
      )}
      <TextField
        label="Email"
        name="email"
        type="email"
        autoComplete="username"
        defaultValue={email}
        autoFocus={!email}
        required
      />
      <PasswordField
        label="Master password"
        name="password"
        autoComplete="current-password"
        autoFocus={email !== ''}
      />
      <ErrorNote>{error}</ErrorNote>
      <Turnstile key={attempt} onToken={setToken} />
      <Button type="submit" busy={busy} disabled={!token}>
        {busy ? 'Unlocking…' : 'Continue'}
      </Button>
    </form>
  );
}

function PasskeyStep({ onRestart }: { onRestart: () => void }) {
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const asked = useRef(false);

  const ask = async () => {
    setBusy(true);
    setError('');
    try {
      await finishSignIn(); // the router moves on when the vault opens
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  };
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void ask();
  }, []);

  return (
    <div className="flex flex-col items-center gap-5 motion-safe:animate-flip">
      <span className="flex size-18 items-center justify-center rounded-full bg-accent/12 text-accent motion-safe:animate-breathe">
        <FingerprintPattern aria-hidden="true" size={36} strokeWidth={1.75} />
      </span>
      <Heading title="Confirm it's you">
        Use the passkey on this device, your phone or your security key.
      </Heading>
      <ErrorNote>{error}</ErrorNote>
      <Button busy={busy} onClick={() => void ask()} className="w-full">
        {busy ? 'Waiting for your passkey…' : 'Try again'}
      </Button>
      <Button variant="ghost" onClick={onRestart}>
        Start again
      </Button>
    </div>
  );
}
