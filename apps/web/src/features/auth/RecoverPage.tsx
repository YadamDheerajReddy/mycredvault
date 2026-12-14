import { FingerprintPattern, Hourglass } from 'lucide-react';
import { type SubmitEvent, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  Button,
  CardPage,
  Choice,
  ErrorNote,
  Heading,
  LABEL,
  INPUT,
  TextField,
} from '../../components/ui.tsx';
import { messageOf } from '../../lib/errors.ts';
import { recall } from '../../lib/local-store.ts';
import { dateTime } from '../../lib/time.ts';
import { NewPassword } from './NewPassword.tsx';
import { Turnstile } from './Turnstile.tsx';
import {
  finishRecovery,
  preload,
  prepareRecovery,
  reportLostPasskeys,
  startRecovery,
} from './vault-session.ts';

/** /recover: a new master password for whoever has the Recovery Key and a passkey. */
export function RecoverPage() {
  const [step, setStep] = useState<'key' | 'password' | 'passkey'>('key');
  const [email, setEmail] = useState('');
  const [resetAt, setResetAt] = useState<number | null>(null);
  return (
    <CardPage>
      <div key={step} className="flex flex-col gap-5 motion-safe:animate-rise">
        {step === 'key' && (
          <KeyStep
            onDone={(address, at) => {
              setEmail(address);
              setResetAt(at);
              setStep('password');
            }}
          />
        )}
        {step === 'password' && (
          <PasswordStep
            email={email}
            resetAt={resetAt}
            onReset={setResetAt}
            onDone={() => setStep('passkey')}
          />
        )}
        {step === 'passkey' && <PasskeyStep />}
        {step === 'key' ? (
          <Link
            to="/login"
            className="inline-flex min-h-11 items-center self-center text-fg-secondary hover:text-fg"
          >
            Back to sign in
          </Link>
        ) : (
          <Button variant="ghost" onClick={() => setStep('key')}>
            Start again
          </Button>
        )}
      </div>
    </CardPage>
  );
}

type KeyStepProps = { onDone: (email: string, resetAt: number | null) => void };

function KeyStep({ onDone }: KeyStepProps) {
  const [known, setKnown] = useState<string>();
  const [token, setToken] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    void recall('email').then((email) => setKnown(email ?? ''));
    preload();
  }, []);
  if (known === undefined) return null;

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    if (!token) return;
    const email = data.get('email') as string;
    setBusy(true);
    setError('');
    try {
      onDone(email, await startRecovery(email, data.get('key') as string, token));
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
      setToken(null);
      setAttempt(attempt + 1);
    }
  };
  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
      <Heading title="Use your Recovery Key">
        The 13 groups you saved when you set up your vault.
      </Heading>
      <TextField
        label="Email"
        name="email"
        type="email"
        autoComplete="username"
        defaultValue={known}
        required
      />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="recovery-key" className={LABEL}>
          Recovery Key
        </label>
        <textarea
          id="recovery-key"
          name="key"
          rows={3}
          maxLength={200}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          required
          className={`${INPUT} py-2.5 font-mono uppercase`}
        />
        <p className="small text-fg-secondary">Spaces, dashes and capital letters don’t matter.</p>
      </div>
      <ErrorNote>{error}</ErrorNote>
      <Turnstile key={attempt} onToken={setToken} />
      <Button type="submit" busy={busy} disabled={!token}>
        Continue
      </Button>
    </form>
  );
}

const PASSKEYS = { have: 'I have a passkey', lost: 'I lost them all' };

type PasswordStepProps = {
  email: string;
  resetAt: number | null;
  onReset: (at: number) => void;
  onDone: () => void;
};

function PasswordStep({ email, resetAt, onReset, onDone }: PasswordStepProps) {
  const [now] = useState(() => Date.now());
  const ready = resetAt !== null && resetAt <= now;
  const [passkeys, setPasskeys] = useState<keyof typeof PASSKEYS>(ready ? 'lost' : 'have');
  const [valid, setValid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const isNew = passkeys === 'lost';

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (failure) {
      setError(messageOf(failure));
    }
    setBusy(false);
  };
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const password = data.get('password') as string;
    if (password !== data.get('confirm')) return setError("The two passwords don't match.");
    void run(async () => {
      await prepareRecovery(password, isNew);
      onDone();
    });
  };

  return (
    <>
      <Heading title="Choose a new master password">
        Your vault stays as it is. You also need a passkey.
      </Heading>
      <Choice
        label="Passkeys"
        options={PASSKEYS}
        value={passkeys}
        onChange={(value) => {
          setPasskeys(value);
          setError('');
        }}
      />
      {isNew && !ready ? (
        <div className="flex flex-col items-center gap-4 text-center">
          <Hourglass aria-hidden="true" size={28} className="text-warn" />
          <p className="text-pretty text-fg-secondary">
            {resetAt === null
              ? 'You can register a new passkey 24 hours after you ask for it. The wait protects you: if someone found your Recovery Key, signing in with any passkey cancels the request.'
              : `You can register a new passkey from ${dateTime.format(resetAt)}. Come back then, with your Recovery Key, within 7 days.`}
          </p>
          <ErrorNote>{error}</ErrorNote>
          {resetAt === null && (
            <Button
              busy={busy}
              onClick={() => void run(async () => onReset(await reportLostPasskeys()))}
            >
              Ask for a new passkey
            </Button>
          )}
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-5">
          <input type="email" autoComplete="username" value={email} readOnly hidden />
          <NewPassword label="New master password" getEmail={() => email} onValid={setValid} />
          {isNew && (
            <p className="small text-pretty text-fg-secondary">
              Your old passkeys, authenticator app and backup codes will stop working.
            </p>
          )}
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" busy={busy} disabled={!valid}>
            Continue
          </Button>
        </form>
      )}
    </>
  );
}

function PasskeyStep() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const asked = useRef(false);
  const ask = async () => {
    setBusy(true);
    setError('');
    try {
      await finishRecovery();
      void navigate('/login');
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  };
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void ask();
    // Once, when the step appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <>
      <span className="flex size-18 items-center justify-center self-center rounded-full bg-accent/12 text-accent motion-safe:animate-breathe">
        <FingerprintPattern aria-hidden="true" size={36} strokeWidth={1.75} />
      </span>
      <Heading title="Confirm with your passkey">
        Then your new master password is saved and every device is signed out.
      </Heading>
      <ErrorNote>{error}</ErrorNote>
      <Button busy={busy} onClick={() => void ask()}>
        {busy ? 'Waiting for your passkey…' : 'Try again'}
      </Button>
    </>
  );
}
