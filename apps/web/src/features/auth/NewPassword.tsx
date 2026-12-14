import { Check, Minus, WandSparkles, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { StrengthMeter } from '../../components/StrengthMeter.tsx';
import { Button, PasswordField } from '../../components/ui.tsx';
import {
  checkStrength,
  isBreached,
  MIN_LENGTH,
  MIN_SCORE,
  type Strength,
  suggestPassphrase,
} from './strength.ts';

type Report = {
  longEnough: boolean;
  strength: Strength | null;
  /** 'unknown' when the breach service could not be reached. */
  breached: boolean | 'unknown' | null;
};
const EMPTY: Report = { longEnough: false, strength: null, breached: null };

/**
 * Master password and confirmation, with a live strength check. The inputs are
 * named `password` and `confirm`; `onValid` says whether the password is allowed.
 */
export function NewPassword({
  label = 'Master password',
  getEmail,
  onValid,
}: {
  label?: string;
  getEmail: () => string;
  onValid: (valid: boolean) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef(0);
  const [report, setReport] = useState(EMPTY);

  useEffect(() => () => clearTimeout(timer.current), []);

  const check = (password: string) => {
    const run = ++latest.current;
    const longEnough = password.length >= MIN_LENGTH;
    onValid(false);
    setReport({ ...EMPTY, longEnough });
    clearTimeout(timer.current);
    if (!password) return;
    timer.current = setTimeout(() => {
      void Promise.all([
        checkStrength(password, getEmail()),
        longEnough ? isBreached(password) : null,
      ]).then(([strength, found]) => {
        if (run !== latest.current) return; // typed on since
        const breached = longEnough ? (found ?? 'unknown') : null;
        setReport({ longEnough, strength, breached });
        onValid(longEnough && strength.score >= MIN_SCORE && breached !== true);
      });
    }, 300);
  };

  const suggest = async () => {
    const phrase = await suggestPassphrase();
    const inputs = root.current?.querySelectorAll('input');
    inputs?.forEach((input) => (input.value = input.name === 'password' ? phrase : ''));
    check(phrase);
  };

  const { longEnough, strength, breached } = report;
  return (
    <div ref={root} className="flex flex-col gap-4">
      <PasswordField
        label={label}
        name="password"
        autoComplete="new-password"
        onChange={(event) => check(event.target.value)}
      />
      <StrengthMeter
        live
        score={strength?.score}
        detail={strength && `Cracking it would take ${strength.crackTime}.`}
      />
      <ul className="flex flex-col gap-1 text-left text-[13px] leading-5">
        <Rule met={longEnough}>At least {MIN_LENGTH} characters</Rule>
        <Rule met={strength && strength.score >= MIN_SCORE}>Hard to guess</Rule>
        <Rule met={breached === 'unknown' ? null : breached === null ? null : !breached}>
          {breached === 'unknown'
            ? "Couldn't check known data breaches"
            : 'Not found in known data breaches'}
        </Rule>
      </ul>
      <Button variant="secondary" onClick={() => void suggest()}>
        <WandSparkles aria-hidden="true" size={18} /> Generate a passphrase for me
      </Button>
      <PasswordField label="Type it again" name="confirm" autoComplete="new-password" />
    </div>
  );
}

function Rule({ met, children }: { met: boolean | null; children: React.ReactNode }) {
  const Icon = met === null ? Minus : met ? Check : X;
  const color = met === null ? 'text-fg-secondary' : met ? 'text-accent' : 'text-danger';
  return (
    <li className="flex items-center gap-2">
      <Icon aria-hidden="true" size={16} className={color} />
      <span className="sr-only">{met === null ? '' : met ? 'Met:' : 'Not met:'}</span>
      <span className="text-fg-secondary">{children}</span>
    </li>
  );
}
