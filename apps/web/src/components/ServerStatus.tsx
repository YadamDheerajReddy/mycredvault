import { useEffect, useState } from 'react';
import { getHealth } from '../lib/api.ts';

type Status = 'checking' | 'online' | 'offline';

const LABEL: Record<Status, string> = {
  checking: 'Checking server…',
  online: 'Server online',
  offline: 'Server unreachable. Refresh to try again.',
};

const DOT: Record<Status, string> = {
  checking: 'bg-fg-muted',
  online: 'bg-accent',
  offline: 'bg-danger',
};

export function ServerStatus() {
  const [status, setStatus] = useState<Status>('checking');

  useEffect(() => {
    const controller = new AbortController();
    getHealth(controller.signal)
      .then((ok) => setStatus(ok ? 'online' : 'offline'))
      .catch(() => {
        if (!controller.signal.aborted) setStatus('offline');
      });
    return () => controller.abort();
  }, []);

  return (
    <p
      role="status"
      className="inline-flex items-center gap-2 rounded-full border border-line bg-raised px-3 py-1 text-[13px] leading-5 font-medium text-fg-secondary"
    >
      <span aria-hidden="true" className={`size-2 rounded-full ${DOT[status]}`} />
      {LABEL[status]}
    </p>
  );
}
