import { CircleCheck, FingerprintPattern, TriangleAlert } from 'lucide-react';
import { type SubmitEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router';
import { Button, CardPage, ErrorNote, Heading, TextField } from '../../components/ui.tsx';
import { api, ApiFailure } from '../../lib/api.ts';
import { messageOf } from '../../lib/errors.ts';
import { useSession } from '../../lib/session.ts';
import { NewPassword } from './NewPassword.tsx';
import { RecoveryKit } from './RecoveryKit.tsx';
import { Turnstile } from './Turnstile.tsx';
import { addPasskey, preload, signUp } from './vault-session.ts';

type Step = 'checking' | 'closed' | 'welcome' | 'password' | 'passkey' | 'kit';
const STEPS: Step[] = ['welcome', 'password', 'passkey', 'kit'];

/** First run only. The link is /setup#token=…: a fragment never reaches server logs. */
export function SetupPage() {
  const { phase, info } = useSession();
  const [token] = useState(() => new URLSearchParams(location.hash.slice(1)).get('token') ?? '');
  const [step, setStep] = useState<Step>(token ? 'checking' : 'closed');
  const [error, setError] = useState('');

  const check = useCallback(
    () =>
      api<{ open: boolean }>('/setup/status', { setupToken: token }).then(
        ({ open }) => setStep(open ? 'welcome' : 'closed'),
        (failure: unknown) => setError(messageOf(failure)),
      ),
    [token],
  );
  useEffect(() => {
    if (!token) return;
    history.replaceState(history.state, '', '/setup'); // keep the token out of the history
    preload();
    void check();
  }, [token, check]);

  if (phase === 'locked') return <Navigate to="/lock" replace />;
  if (phase === 'unlocked' && (info?.recoveryKitConfirmed || !STEPS.includes(step))) {
    return <Navigate to="/app/vault" replace />;
  }

  return (
    <CardPage wide>
      <div key={step} className="flex flex-col gap-6 motion-safe:animate-rise">
        {STEPS.includes(step) && <Progress current={STEPS.indexOf(step) + 1} />}
        {step === 'checking' &&
          (error ? (
            <>
              <ErrorNote>{error}</ErrorNote>
              <Button
                onClick={() => {
                  setError('');
                  void check();
                }}
              >
                Try again
              </Button>
            </>
          ) : (
            <p role="status" className="text-center text-fg-secondary">
              Checking your setup link…
            </p>
          ))}
        {step === 'closed' && (
          <>
            <Heading title="Setup is closed">
              This vault already has an owner, or the setup link is not valid.
            </Heading>
            <Link to="/login" className="text-center font-medium text-accent hover:underline">
              Go to sign in
            </Link>
          </>
        )}
        {step === 'welcome' && <Welcome onNext={() => setStep('password')} />}
        {step === 'password' && (
          <Password setupToken={token} notice={error} onNext={() => setStep('passkey')} />
        )}
        {step === 'passkey' && (
          <Passkey
            onNext={() => setStep('kit')}
            onExpired={() => {
              setError('That took too long, so we have to start over. Nothing was saved.');
              setStep('password');
            }}
          />
        )}
        {step === 'kit' && <RecoveryKit />}
      </div>
    </CardPage>
  );
}

function Progress({ current }: { current: number }) {
  return (
    <p className="flex items-center justify-center gap-2 print:hidden">
      <span className="sr-only">Step {current} of 4</span>
      {STEPS.map((step, i) => (
        <span
          key={step}
          aria-hidden="true"
          className={`h-1.5 rounded-full ${i + 1 === current ? 'w-6 bg-accent' : 'w-1.5 bg-line'}`}
        />
      ))}
    </p>
  );
}

function Welcome({ onNext }: { onNext: () => void }) {
  if (!('PublicKeyCredential' in window)) {
    return (
      <Heading title="This browser can't create passkeys">
        Use the latest Chrome, Edge, Safari or Firefox.
      </Heading>
    );
  }
  return (
    <>
      <img src="/favicon.svg" alt="" width={56} height={56} className="self-center" />
      <Heading title="Your secrets. Only yours.">
        Everything is encrypted on this device before it is uploaded. The server only ever stores
        scrambled bytes.
      </Heading>
      <Button onClick={onNext}>Create my vault</Button>
    </>
  );
}

function Password({
  setupToken,
  notice,
  onNext,
}: {
  setupToken: string;
  notice: string;
  onNext: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [token, setToken] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [valid, setValid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(notice);

  const read = (name: string) =>
    (form.current?.elements.namedItem(name) as HTMLInputElement | null)?.value ?? '';

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token || !valid) return;
    const password = read('password');
    if (password !== read('confirm')) return setError("The two passwords don't match.");
    setBusy(true);
    setError('');
    try {
      await signUp({ setupToken, email: read('email'), password, turnstileToken: token });
      onNext();
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
      setToken(null);
      setAttempt(attempt + 1);
    }
  };

  return (
    <form ref={form} onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
      <Heading title="Choose your master password">
        It unlocks everything, and it never leaves this device.
      </Heading>
      <TextField
        label="Email"
        name="email"
        type="email"
        autoComplete="username"
        autoFocus
        required
      />
      <NewPassword getEmail={() => read('email')} onValid={setValid} />
      <p className="flex items-start gap-2 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-left text-[13px] leading-5">
        <TriangleAlert aria-hidden="true" size={18} className="mt-px shrink-0 text-warn" />
        We can't reset this. Nobody can.
      </p>
      <ErrorNote>{error}</ErrorNote>
      <Turnstile key={attempt} onToken={setToken} />
      <Button type="submit" busy={busy} disabled={!valid || !token}>
        {busy ? 'Creating your keys…' : 'Continue'}
      </Button>
    </form>
  );
}

function Passkey({ onNext, onExpired }: { onNext: () => void; onExpired: () => void }) {
  const [names, setNames] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const add = async () => {
    setBusy(true);
    setError('');
    try {
      const name = await addPasskey();
      setNames([...names, name]);
    } catch (failure) {
      const expired = failure instanceof ApiFailure && failure.code !== 'OFFLINE';
      if (expired && names.length === 0) return onExpired();
      setError(messageOf(failure));
    }
    setBusy(false);
  };

  const added = names.length > 0;
  return (
    <>
      <span className="flex size-18 items-center justify-center self-center rounded-full bg-accent/12 text-accent">
        <FingerprintPattern aria-hidden="true" size={36} strokeWidth={1.75} />
      </span>
      <Heading title={added ? 'Passkey added' : 'Add a passkey'}>
        {added
          ? 'Add another on a second device, so losing one does not lock you out.'
          : 'Your fingerprint, face, phone or security key. You will need it together with your password.'}
      </Heading>
      {added && (
        <ul aria-label="Your passkeys" className="flex flex-col gap-2">
          {names.map((name, i) => (
            <li
              key={i}
              className="flex items-center gap-2 rounded-lg border border-line bg-overlay px-3 py-2"
            >
              <CircleCheck aria-hidden="true" size={18} className="text-accent" /> {name}
            </li>
          ))}
        </ul>
      )}
      <ErrorNote>{error}</ErrorNote>
      <Button variant={added ? 'secondary' : 'primary'} busy={busy} onClick={() => void add()}>
        {added ? 'Add another (recommended)' : 'Add a passkey'}
      </Button>
      {added && (
        <Button disabled={busy} onClick={onNext}>
          Continue
        </Button>
      )}
    </>
  );
}
