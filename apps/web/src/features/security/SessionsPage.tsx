import type { ActiveSession } from '@mcv/shared/account';
import { Monitor, OctagonX } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { ConfirmDialog } from '../../components/Dialog.tsx';
import { showToast } from '../../components/toast.tsx';
import { Button, ErrorNote } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { messageOf } from '../../lib/errors.ts';
import { ago, dateTime } from '../../lib/time.ts';
import { panic } from '../auth/vault-session.ts';
import { SecurityLayout } from './SecurityPage.tsx';

const SOON_MS = 90_000;

/** /app/security/sessions */
export function SessionsPage() {
  const [sessions, setSessions] = useState<ActiveSession[] | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [panicking, setPanicking] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(
    () =>
      api<{ sessions: ActiveSession[] }>('/security/sessions').then(
        ({ sessions: list }) => {
          setSessions(list);
          setLoadedAt(Date.now());
        },
        (failure: unknown) => setError(messageOf(failure)),
      ),
    [],
  );
  useEffect(() => void load(), [load]);

  const end = async ({ id, deviceLabel }: ActiveSession) => {
    setBusy(id);
    setError('');
    try {
      await api(`/security/sessions/${id}`, undefined, 'DELETE');
      showToast(`${deviceLabel} is signed out`);
    } catch (failure) {
      setError(messageOf(failure));
    }
    await load();
    setBusy('');
  };

  return (
    <SecurityLayout title="Devices" text="Everywhere your account is signed in right now.">
      <section className="flex flex-col items-start gap-4 rounded-xl border border-danger p-5">
        <h2 className="heading-2">Lost a device, or something looks wrong?</h2>
        <p className="text-pretty text-fg-secondary">
          Panic Lock signs out every device at once, including this one, and wipes the keys from its
          memory.
        </p>
        <Button variant="danger" onClick={() => setPanicking(true)}>
          <OctagonX aria-hidden="true" size={18} /> Panic Lock
        </Button>
      </section>
      <ErrorNote>{error}</ErrorNote>
      {!sessions && !error && <p role="status">Loading…</p>}
      <ul className="flex flex-col gap-3">
        {sessions?.map((session) => {
          const { id, deviceLabel, city, country, createdAt, lastActiveAt, current } = session;
          const place = [city, country].filter(Boolean).join(', ');
          return (
            <li key={id} className="card flex flex-wrap items-center gap-4 p-4">
              <Monitor aria-hidden="true" size={22} className="shrink-0 text-fg-secondary" />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {deviceLabel}
                  {current && (
                    <span className="rounded-full bg-accent/12 px-2 text-[13px] leading-6 text-accent">
                      This device
                    </span>
                  )}
                </p>
                <p className="small text-fg-secondary">
                  {place && `${place} · `}
                  {loadedAt - lastActiveAt < SOON_MS
                    ? 'Active now'
                    : `Active ${ago(lastActiveAt)}`}{' '}
                  · Signed in {dateTime.format(createdAt)}
                </p>
              </div>
              {!current && (
                <Button
                  variant="secondary"
                  busy={busy === id}
                  aria-label={`Sign out ${deviceLabel}`}
                  onClick={() => void end(session)}
                >
                  Sign out
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {panicking && (
        <ConfirmDialog
          title="Sign out everywhere and lock?"
          action="Panic Lock"
          onClose={() => setPanicking(false)}
          onConfirm={panic}
        >
          You confirm with a passkey. Afterwards every device has to sign in again.
        </ConfirmDialog>
      )}
    </SecurityLayout>
  );
}
