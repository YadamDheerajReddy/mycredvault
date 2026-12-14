import { fromB64url } from '@mcv/crypto';
import type { ItemRecord } from '@mcv/shared/vault-api';
import { useEffect, useMemo, useState } from 'react';
import { ErrorNote } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { messageOf } from '../../lib/errors.ts';

const HEX_BYTES = 640;

/**
 * The right half of X-Ray Mode: the row in the server's database, fetched again so it
 * is what the server holds and not what this device remembers.
 */
export function XRay({ id, revision }: { id: string; revision: number }) {
  const [record, setRecord] = useState<ItemRecord | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    api<{ record: ItemRecord }>(`/vault/items/${id}`).then(
      (data) => current && setRecord(data.record),
      (failure: unknown) => current && setError(messageOf(failure)),
    );
    return () => {
      current = false;
    };
  }, [id, revision]);

  return (
    <section
      aria-labelledby="server-view"
      className="flex min-w-0 flex-col gap-3 rounded-xl border border-violet/50 bg-base p-4 shadow-[0_0_32px_-8px] shadow-violet/50 motion-safe:animate-rise"
    >
      <h2 id="server-view" className="font-semibold text-violet">
        What the server sees
      </h2>
      <ErrorNote>{error}</ErrorNote>
      {record && <Record record={record} />}
    </section>
  );
}

function Record({ record }: { record: ItemRecord }) {
  const hex = useMemo(() => hexOf(String(record.envelope)), [record]);
  const size = Number(record.envelope_size).toLocaleString('en-IN');
  return (
    <>
      <div className="relative overflow-hidden rounded-lg border border-line">
        {/* The focus lets keyboard users scroll it. */}
        <pre
          tabIndex={0}
          aria-label="Database record"
          className="max-h-96 overflow-y-auto p-3 font-mono text-xs leading-5 break-all whitespace-pre-wrap"
        >
          {'{\n'}
          {Object.entries(record).map(([key, value], i, all) => (
            <span key={key}>
              {'  '}
              <span className="text-info">{JSON.stringify(key)}</span>:{' '}
              <span className={typeof value === 'string' ? 'text-fg-secondary' : 'text-warn'}>
                {JSON.stringify(value)}
              </span>
              {i < all.length - 1 && ','}
              {'\n'}
            </span>
          ))}
          {'}'}
        </pre>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 h-px bg-violet opacity-0 shadow-[0_0_12px_2px] shadow-violet motion-safe:animate-scan motion-safe:opacity-70"
        />
      </div>
      <div
        aria-hidden="true"
        className="h-24 overflow-hidden rounded-lg border border-line p-3 font-mono text-[11px] leading-4 text-fg-muted mask-y-from-70%"
      >
        <p className="break-all motion-safe:animate-stream">{hex}</p>
      </div>
      <p className="small text-pretty text-fg-secondary">
        The server stores {size} bytes of noise. It can’t read the title or your notes, or even tell
        what kind of item this is.
      </p>
    </>
  );
}

function hexOf(envelope: string): string {
  const { ct } = JSON.parse(envelope) as { ct: string };
  return Array.from(fromB64url(ct).subarray(0, HEX_BYTES), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join(' ');
}
