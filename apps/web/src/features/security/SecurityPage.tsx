import {
  CircleCheck,
  CircleAlert,
  Clock,
  Copy,
  type LucideIcon,
  ShieldAlert,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button, BUTTON, BUTTON_BASE, ErrorNote } from '../../components/ui.tsx';
import { messageOf } from '../../lib/errors.ts';
import { useOnlyPasskey, usePasskeys } from '../auth/passkeys.ts';
import { checkBreaches, fixNext, type Problem, PROBLEMS, scoreOf, useHealth } from './health.ts';
import { ScoreRing } from './ScoreRing.tsx';

type Info = { label: string; text: string; icon: LucideIcon; color: string; fix: string };
const INFO: Record<Problem, Info> = {
  breached: {
    label: 'Breached',
    text: 'Found in a known data breach',
    icon: ShieldAlert,
    color: 'text-danger',
    fix: 'breached password',
  },
  reused: {
    label: 'Reused',
    text: 'Used for more than one login',
    icon: Copy,
    color: 'text-warn',
    fix: 'reused password',
  },
  weak: {
    label: 'Weak',
    text: 'Too easy to guess',
    icon: TriangleAlert,
    color: 'text-warn',
    fix: 'weak password',
  },
  old: {
    label: 'Old',
    text: 'Not changed for over a year',
    icon: Clock,
    color: 'text-info',
    fix: 'old password',
  },
};

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

/** /app/security */
export function SecurityPage() {
  const { health, ready, unchecked, checking, scores } = useHealth();
  const onlyPasskey = useOnlyPasskey();
  const passkeys = usePasskeys((state) => state.passkeys);
  const [error, setError] = useState('');
  const next = fixNext(health, onlyPasskey);

  const check = async () => {
    setError('');
    try {
      await checkBreaches();
    } catch (failure) {
      setError(messageOf(failure));
    }
  };

  if (!ready) {
    return (
      <p role="status" className="p-5 text-fg-secondary sm:p-8">
        Checking your passwords on this device…
      </p>
    );
  }
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 p-5 sm:p-8">
      <header className="flex flex-col gap-1">
        <h1 className="heading-1">Security Score</h1>
        <p className="text-pretty text-fg-secondary">
          Worked out on this device. The server never learns the result.
        </p>
      </header>

      <section className="card flex flex-col items-center gap-6 p-6 sm:flex-row sm:gap-8">
        <ScoreRing score={scoreOf(health, onlyPasskey)} />
        <div className="flex flex-1 flex-col gap-3 text-center sm:text-left">
          <h2 className="heading-2">
            {next ? 'Fix next' : scores.size > 0 ? 'Nothing to fix' : 'No passwords yet'}
          </h2>
          {next ? (
            <NextStep
              next={next}
              count={next.problem === 'passkey' ? 1 : health[next.problem].size}
            />
          ) : (
            <p className="text-pretty text-fg-secondary">
              {scores.size > 0
                ? unchecked > 0
                  ? 'Your passwords look good so far. Check them for known breaches below.'
                  : 'Your passwords are strong, different from each other and not in known breaches.'
                : 'Add your logins, and this page tells you which passwords to change first.'}
            </p>
          )}
        </div>
      </section>

      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {PROBLEMS.map((problem) => {
          const { label, text, icon: Icon, color } = INFO[problem];
          const count = health[problem].size;
          const unknown = problem === 'breached' && unchecked > 0 && count === 0;
          return (
            <li key={problem}>
              <Link
                to={`/app/vault?filter=${problem}`}
                className="card flex h-full flex-col gap-1 p-4 transition-colors hover:border-fg-muted"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="font-medium">{label}</span>
                  <Icon
                    aria-hidden="true"
                    size={18}
                    className={count > 0 ? color : 'text-fg-muted'}
                  />
                </span>
                <span className="text-3xl leading-10 font-semibold tabular-nums">
                  {unknown ? '–' : count}
                </span>
                <span className="small text-fg-secondary">
                  {unknown ? 'Not checked yet' : text}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>

      <section className="card flex flex-col gap-4 p-5">
        <h2 className="heading-2">Known data breaches</h2>
        <p className="text-pretty text-fg-secondary">
          Compares your passwords with Have I Been Pwned. Your passwords stay here: only the first 5
          characters of each one’s SHA-1 hash are sent, which hundreds of other passwords share.
        </p>
        <ErrorNote>{error}</ErrorNote>
        {unchecked > 0 ? (
          <Button busy={checking} onClick={() => void check()} className="self-start">
            {checking
              ? `${plural(unchecked, 'password')} left…`
              : `Check ${plural(unchecked, 'password')}`}
          </Button>
        ) : (
          <p role="status" className="flex items-center gap-2 font-medium">
            <CircleCheck aria-hidden="true" size={18} className="text-accent" />
            {scores.size > 0 ? 'All passwords checked since you unlocked.' : 'Nothing to check.'}
          </p>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="heading-2">Your account</h2>
        <ul className="card divide-y divide-line">
          <AccountRow good={!onlyPasskey}>
            {passkeys ? plural(passkeys.length, 'passkey') : 'Passkeys'}
            {onlyPasskey && (
              <>
                . If you lose that device, you can’t sign in.{' '}
                <Link to="/app/settings" className="font-medium text-accent underline">
                  Add a second one
                </Link>
              </>
            )}
          </AccountRow>
          {/* The vault stays closed until this is done, so it is always true here. */}
          <AccountRow good>Recovery Key saved</AccountRow>
        </ul>
      </section>
    </div>
  );
}

function NextStep({
  next,
  count,
}: {
  next: NonNullable<ReturnType<typeof fixNext>>;
  count: number;
}) {
  const { problem, points } = next;
  const passkey = problem === 'passkey';
  return (
    <>
      <p className="text-pretty text-fg-secondary">
        {passkey ? 'Add a second passkey' : `Change ${plural(count, INFO[problem].fix)}`}
        {points > 0 && (
          <>
            {' '}
            for <strong className="text-fg">+{plural(points, 'point')}</strong>
          </>
        )}
        .
      </p>
      <Link
        to={passkey ? '/app/settings' : `/app/vault?filter=${problem}`}
        className={`${BUTTON_BASE} ${BUTTON.primary} self-center sm:self-start`}
      >
        {passkey ? 'Open settings' : 'Show them'}
      </Link>
    </>
  );
}

function AccountRow({ good, children }: { good: boolean; children: React.ReactNode }) {
  const Icon = good ? ShieldCheck : CircleAlert;
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <Icon
        aria-hidden="true"
        size={18}
        className={`shrink-0 ${good ? 'text-accent' : 'text-warn'}`}
      />
      <p className="text-pretty">{children}</p>
    </li>
  );
}
