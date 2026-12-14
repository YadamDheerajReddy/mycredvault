import { Copy, FileDown, Printer } from 'lucide-react';
import { type SubmitEvent, useEffect, useRef, useState } from 'react';
import { Button, ErrorNote, Heading, TextField } from '../../components/ui.tsx';
import { messageOf } from '../../lib/errors.ts';
import { useSession } from '../../lib/session.ts';
import {
  confirmRecoveryKey,
  copyRecoveryKey,
  downloadRecoveryKit,
  matchesRecoveryGroup,
  showRecoveryKey,
} from './vault-session.ts';

const GROUPS = Array.from({ length: 13 }, (_, i) => i + 1);

/** Shows the Recovery Key once and checks that it was written down. Cannot be skipped. */
export function RecoveryKit() {
  const email = useSession((state) => state.info?.user.email);
  const list = useRef<HTMLOListElement>(null);
  const [status, setStatus] = useState<'loading' | 'show' | 'check'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!list.current) return;
    showRecoveryKey(list.current.querySelectorAll('[data-group]')).then(
      () => setStatus('show'),
      (failure: unknown) => setError(messageOf(failure)),
    );
  }, [attempt]);

  const check = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const matches = await Promise.all([
        matchesRecoveryGroup(2, data.get('group3') as string),
        matchesRecoveryGroup(8, data.get('group9') as string),
      ]);
      if (matches.every(Boolean)) return await confirmRecoveryKey();
      setError("Those groups don't match. Check what you saved and try again.");
    } catch (failure) {
      setError(messageOf(failure));
    }
    setBusy(false);
  };

  const copy = () =>
    copyRecoveryKey().then(
      () => setCopied(true),
      () => setError("Couldn't copy. Print it or write it down instead."),
    );

  const save = () =>
    downloadRecoveryKit().catch(() => setError("Couldn't make the PDF. Print the key instead."));

  const checking = status === 'check';
  return (
    <div className="flex flex-col gap-5">
      <Heading title={checking ? 'Check your copy' : 'Save your Recovery Key'}>
        {checking
          ? 'Type groups 3 and 9 from the copy you saved.'
          : 'If you forget your master password, this key is the only way back in. Keep it on paper, away from this device.'}
      </Heading>

      {/* Stays in the page while checking, so going back does not need a new key. */}
      <div className={checking ? 'hidden' : 'rounded-xl bg-slate-100 p-5 text-slate-900'}>
        <p className="hidden text-xl font-semibold print:block">MyCredVault Recovery Key</p>
        <p className="mb-4 hidden print:block">
          {email} · {location.origin} · {new Date().toLocaleDateString()}
        </p>
        <ol
          ref={list}
          aria-label="Recovery Key"
          className="grid grid-cols-3 gap-x-4 gap-y-3 sm:grid-cols-4"
        >
          {GROUPS.map((n) => (
            <li key={n} className="flex items-baseline gap-2">
              <span className="w-5 text-right text-xs text-slate-500">{n}</span>
              <span data-group={n} className="font-mono text-lg font-semibold">
                ····
              </span>
            </li>
          ))}
        </ol>
        <p className="mt-4 hidden print:block">
          Anyone with this key can open your vault. Never photograph it or store it online.
        </p>
      </div>

      <div className="flex flex-col gap-3 print:hidden">
        {error && !checking && <ErrorNote>{error}</ErrorNote>}
        {status === 'loading' && error && (
          <Button
            onClick={() => {
              setError('');
              setAttempt(attempt + 1);
            }}
          >
            Try again
          </Button>
        )}
        {status === 'show' && (
          <>
            <Button variant="secondary" onClick={() => void save()}>
              <FileDown aria-hidden="true" size={18} /> Download Emergency Kit (PDF)
            </Button>
            <div className="grid grid-cols-2 gap-3">
              <Button variant="secondary" onClick={() => print()}>
                <Printer aria-hidden="true" size={18} /> Print
              </Button>
              <Button variant="secondary" onClick={() => void copy()}>
                <Copy aria-hidden="true" size={18} /> {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <p role="status" className="text-center text-[13px] leading-5 text-fg-secondary">
              {copied && 'Copied. Clear your clipboard once you have saved it.'}
            </p>
            <Button
              onClick={() => {
                setError('');
                setStatus('check');
              }}
            >
              I have saved it
            </Button>
          </>
        )}
        {checking && (
          <form onSubmit={(event) => void check(event)} className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3">
              {[3, 9].map((n) => (
                <TextField
                  key={n}
                  label={`Group ${n}`}
                  name={`group${n}`}
                  mono
                  autoComplete="off"
                  spellCheck={false}
                  autoFocus={n === 3}
                  className="text-center uppercase"
                  required
                />
              ))}
            </div>
            <ErrorNote>{error}</ErrorNote>
            <Button type="submit" busy={busy}>
              Open my vault
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setError('');
                setStatus('show');
              }}
            >
              Show the key again
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
