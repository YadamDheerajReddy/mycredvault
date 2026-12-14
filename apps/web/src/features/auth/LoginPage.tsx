import type { Factor } from '@mcv/shared/auth';
import { FingerprintPattern, Timer } from 'lucide-react';
import { type SubmitEvent, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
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
import { type CodeFactor, finishSignIn, preload, startSignIn } from './vault-session.ts';

const PRELOAD_AFTER_MS = 500;

const QUIET_LINK =
  'inline-flex min-h-11 items-center text-fg-secondary underline-offset-4 hover:text-fg hover:underline';

const OTHER_WAY: Record<Factor, string> = {
  passkey: 'Use a passkey',
  totp: 'Use an authenticator code',
  backup: 'Use a backup code',
};

export function LoginPage() {
  const [step, setStep] = useState<'password' | Factor>('password');
  const [factors, setFactors] = useState<Factor[]>([]);
  const restart = () => setStep('password');
  return (
    <CardPage>
      {step === 'password' ? (
        <PasswordStep
          onDone={(found) => {
            setFactors(found);
            setStep('passkey');
          }}
        />
      ) : (
        <div key={step} className="flex flex-col gap-5 motion-safe:animate-flip">
          {step === 'passkey' ? <PasskeyStep /> : <CodeStep method={step} />}
          <div className="flex flex-col items-center">
            {factors
              .filter((factor) => factor !== step)
              .map((factor) => (
                <Button key={factor} variant="ghost" onClick={() => setStep(factor)}>
                  {OTHER_WAY[factor]}
                </Button>
              ))}
            <Button variant="ghost" onClick={restart}>
              Start again
            </Button>
          </div>
        </div>
      )}
    </CardPage>
  );
}

function PasswordStep({ onDone }: { onDone: (factors: Factor[]) => void }) {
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
      onDone(await startSignIn(data.get('email') as string, data.get('password') as string, token));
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
      <div className="flex flex-col items-center">
        <Link to="/recover" className={QUIET_LINK}>
          Forgot your master password?
        </Link>
        <Link to="/security" className={QUIET_LINK}>
          How your secrets are protected
        </Link>
      </div>
    </form>
  );
}

function PasskeyStep() {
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
    <div className="flex flex-col items-center gap-5">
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
    </div>
  );
}

function CodeStep({ method }: { method: CodeFactor }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const totp = method === 'totp';

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem('code') as HTMLInputElement;
    setBusy(true);
    setError('');
    try {
      await finishSignIn({ method, text: input.value });
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
      input.select();
    }
  };
  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
      <span className="flex size-18 items-center justify-center self-center rounded-full bg-accent/12 text-accent">
        <Timer aria-hidden="true" size={36} strokeWidth={1.75} />
      </span>
      <Heading title={totp ? 'Enter your code' : 'Enter a backup code'}>
        {totp
          ? 'The 6 digits your authenticator app shows for MyCredVault.'
          : 'One of the 10 codes you saved. Each works once.'}
      </Heading>
      <TextField
        label={totp ? 'Code' : 'Backup code'}
        name="code"
        mono
        autoComplete={totp ? 'one-time-code' : 'off'}
        inputMode={totp ? 'numeric' : 'text'}
        maxLength={40}
        spellCheck={false}
        className="text-center"
        autoFocus
        required
      />
      <ErrorNote>{error}</ErrorNote>
      <Button type="submit" busy={busy}>
        Open my vault
      </Button>
    </form>
  );
}
