import type { AuditEvent, EventPage } from '@mcv/shared/account';
import { Info, type LucideIcon, ShieldAlert, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Button, ErrorNote } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { messageOf } from '../../lib/errors.ts';
import { date } from '../../lib/time.ts';
import { describe } from './events.ts';
import { SecurityLayout } from './SecurityPage.tsx';

const LEVEL: Record<AuditEvent['severity'], { icon: LucideIcon; color: string; text: string }> = {
  info: { icon: Info, color: 'text-info', text: '' },
  warn: { icon: TriangleAlert, color: 'text-warn', text: 'Worth a look: ' },
  critical: { icon: ShieldAlert, color: 'text-danger', text: 'Important: ' },
};
const time = new Intl.DateTimeFormat('en-IN', { timeStyle: 'short' });

/** /app/security/activity */
export function ActivityPage() {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  /** undefined before the first page has arrived, null after the last. */
  const [cursor, setCursor] = useState<string | null>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(
    (from?: string) =>
      api<EventPage>(`/security/events${from ? `?cursor=${from}` : ''}`)
        .then(
          (page) => {
            setEvents((before) => (from ? [...before, ...page.events] : page.events));
            setCursor(page.nextCursor);
          },
          (failure: unknown) => setError(messageOf(failure)),
        )
        .finally(() => setBusy(false)),
    [],
  );
  useEffect(() => void load(), [load]);

  const days = new Map<string, AuditEvent[]>();
  for (const event of events) {
    const day = date.format(event.createdAt);
    days.set(day, [...(days.get(day) ?? []), event]);
  }
  return (
    <SecurityLayout
      title="Activity"
      text="What happened to your account. Something you don’t recognise? Use Panic Lock under Devices."
    >
      {[...days].map(([day, list]) => (
        <section key={day} className="flex flex-col gap-3">
          <h2 className="font-semibold">{day}</h2>
          <ul className="card divide-y divide-line">
            {list.map((event) => {
              const { icon: Icon, color, text } = LEVEL[event.severity];
              const from = [event.deviceLabel, event.country, event.ip].filter(Boolean).join(' · ');
              return (
                <li key={event.id} className="flex items-start gap-3 px-4 py-3">
                  <Icon aria-hidden="true" size={18} className={`mt-0.5 shrink-0 ${color}`} />
                  <div className="min-w-0 flex-1">
                    <p className="break-words">
                      <span className="sr-only">{text}</span>
                      {describe(event)}
                    </p>
                    <p className="small break-words text-fg-secondary">{from}</p>
                  </div>
                  <time
                    dateTime={new Date(event.createdAt).toISOString()}
                    className="small shrink-0 text-fg-secondary tabular-nums"
                  >
                    {time.format(event.createdAt)}
                  </time>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <ErrorNote>{error}</ErrorNote>
      {cursor !== null && (
        <Button
          variant="secondary"
          busy={busy}
          className="self-center"
          onClick={() => {
            setBusy(true);
            setError('');
            void load(cursor);
          }}
        >
          {busy ? 'Loading…' : cursor ? 'Show more' : 'Try again'}
        </Button>
      )}
      <p className="small text-fg-secondary">Events older than 180 days are deleted.</p>
    </SecurityLayout>
  );
}
