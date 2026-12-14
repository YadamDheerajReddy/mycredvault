import { FileUp } from 'lucide-react';
import { type SubmitEvent, useId, useMemo, useRef, useState } from 'react';
import { Dialog } from '../../components/Dialog.tsx';
import { showToast } from '../../components/toast.tsx';
import { Button, ErrorNote, INPUT, LABEL, PasswordField } from '../../components/ui.tsx';
import { api } from '../../lib/api.ts';
import { messageOf } from '../../lib/errors.ts';
import { subtitle, TYPES } from '../vault/item-types.ts';
import { importItems, useVault } from '../vault/store.ts';
import {
  type Columns,
  COLUMNS,
  findDuplicates,
  fromRows,
  inspect,
  openMcv,
  type Parsed,
} from './import.ts';

const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

type Step =
  | { step: 'passphrase'; text: string }
  | { step: 'columns'; rows: string[][]; columns: Columns }
  | { step: 'preview'; parsed: Parsed };

export function ImportSection() {
  const picker = useRef<HTMLInputElement>(null);
  const readOnly = useVault((state) => state.tamper !== null);
  const [step, setStep] = useState<Step | null>(null);
  const [error, setError] = useState('');

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setError('');
    if (file.size > MAX_IMPORT_BYTES) return setError('This file is too large to import.');
    try {
      const text = await file.text();
      const found = inspect(text);
      if (found.kind === 'mcv') setStep({ step: 'passphrase', text });
      else if (found.kind === 'ready') setStep({ step: 'preview', parsed: found.parsed });
      else setStep({ step: 'columns', rows: found.rows, columns: found.columns });
    } catch (failure) {
      setError(messageOf(failure));
    }
  };
  const close = () => setStep(null);
  const preview = (parsed: Parsed) => setStep({ step: 'preview', parsed });

  return (
    <section className="flex flex-col gap-4">
      <h2 className="heading-2">Import</h2>
      <p className="text-pretty text-fg-secondary">
        Bring your passwords from Bitwarden (.json), Chrome, Edge, Firefox or any other app that
        exports CSV, or from a MyCredVault export (.mcv). The file is read on this device and
        encrypted before anything is uploaded.
      </p>
      <ErrorNote>{error}</ErrorNote>
      <Button
        variant="secondary"
        className="self-start"
        disabled={readOnly}
        onClick={() => picker.current?.click()}
      >
        <FileUp aria-hidden="true" size={18} /> Choose a file
      </Button>
      <input
        ref={picker}
        type="file"
        accept=".json,.csv,.mcv"
        hidden
        aria-label="File to import"
        onChange={(event) => {
          void choose(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      {step?.step === 'passphrase' && (
        <PassphraseDialog text={step.text} onDone={preview} onClose={close} />
      )}
      {step?.step === 'columns' && <ColumnsDialog {...step} onDone={preview} onClose={close} />}
      {step?.step === 'preview' && <PreviewDialog parsed={step.parsed} onClose={close} />}
    </section>
  );
}

type Next = { onDone: (parsed: Parsed) => void; onClose: () => void };

function PassphraseDialog({ text, onDone, onClose }: Next & { text: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const open = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const passphrase = new FormData(event.currentTarget).get('passphrase') as string;
    setBusy(true);
    setError('');
    await new Promise((resolve) => setTimeout(resolve, 50)); // decrypting blocks the page
    try {
      onDone(openMcv(text, passphrase));
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  };
  return (
    <Dialog title="Open the encrypted export" onClose={onClose}>
      <form onSubmit={(event) => void open(event)} className="flex flex-col gap-5">
        <PasswordField label="Export passphrase" name="passphrase" autoComplete="off" autoFocus />
        <ErrorNote>{error}</ErrorNote>
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={busy}>
            {busy ? 'Decrypting…' : 'Open'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

type ColumnsProps = Next & { rows: string[][]; columns: Columns };

function ColumnsDialog({ rows, columns: guessed, onDone, onClose }: ColumnsProps) {
  const id = useId();
  const [columns, setColumns] = useState(guessed);
  const headers = rows[0] ?? [];
  return (
    <Dialog title="Which column is which?" onClose={onClose}>
      <p className="text-pretty text-fg-secondary">
        Check the match. Columns you leave out are kept as hidden fields.
      </p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {Object.entries(COLUMNS).map(([key, label]) => (
          <div key={key} className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-${key}`} className={LABEL}>
              {label}
            </label>
            <select
              id={`${id}-${key}`}
              value={columns[key as keyof Columns]}
              onChange={(event) => setColumns({ ...columns, [key]: Number(event.target.value) })}
              className={INPUT}
            >
              <option value={-1}>Not in this file</option>
              {headers.map((header, i) => (
                <option key={i} value={i}>
                  {header || `Column ${i + 1}`}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>
      <div className="flex justify-end gap-3">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={() => onDone(fromRows(rows, columns))}>Continue</Button>
      </div>
    </Dialog>
  );
}

const plural = (count: number) => `${count} ${count === 1 ? 'item' : 'items'}`;

function PreviewDialog({ parsed, onClose }: { parsed: Parsed; onClose: () => void }) {
  const { source, entries, failed } = parsed;
  const items = useVault((state) => state.items);
  const duplicates = useMemo(() => findDuplicates(entries, items), [entries, items]);
  /** What the owner changed. Otherwise everything but duplicates is imported. */
  const [picked, setPicked] = useState<ReadonlyMap<number, boolean>>(new Map());
  const [done, setDone] = useState<number | null>(null);
  const [error, setError] = useState('');
  const isOn = (i: number) => picked.get(i) ?? !duplicates[i];
  const chosen = entries.filter((_, i) => isOn(i));
  const skipped = duplicates.filter(Boolean).length;

  const run = async () => {
    setError('');
    setDone(0);
    try {
      await importItems(chosen, setDone);
      // Only for the activity log.
      await api('/vault/import/log', { source, count: chosen.length }).catch(() => undefined);
      onClose();
      showToast(`Imported ${plural(chosen.length)}. Now delete the file.`);
    } catch (failure) {
      setPicked(new Map()); // what was saved shows up as a duplicate now
      setError(`${messageOf(failure)} Items already saved are unticked. Import again to go on.`);
      setDone(null);
    }
  };

  const busy = done !== null;
  return (
    <Dialog title={`Import ${plural(chosen.length)}?`} wide onClose={() => !busy && onClose()}>
      {skipped > 0 && (
        <p className="text-pretty text-fg-secondary">
          {plural(skipped)} looked the same as one you already have, and{' '}
          {skipped === 1 ? 'is' : 'are'} not ticked.
        </p>
      )}
      {failed.length > 0 && (
        <p className="text-pretty text-warn">
          {plural(failed.length)} can’t be read and will be left out:{' '}
          {failed.slice(0, 5).join(', ')}
          {failed.length > 5 && '…'}
        </p>
      )}
      <ul
        tabIndex={0}
        aria-label="Items in the file"
        className="card max-h-[45dvh] divide-y divide-line overflow-y-auto bg-base"
      >
        {entries.map(({ item, folder }, i) => (
          <li key={i} className="row">
            <label className="flex min-h-14 items-center gap-3 px-3">
              <input
                type="checkbox"
                checked={isOn(i)}
                disabled={busy}
                onChange={(event) => setPicked(new Map(picked).set(i, event.target.checked))}
                className="size-5 shrink-0 accent-accent"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{item.title}</span>
                <span className="small block truncate text-fg-secondary">
                  {[TYPES[item.type].label, subtitle(item), folder].filter(Boolean).join(' · ')}
                </span>
              </span>
              {duplicates[i] && <span className="small text-warn">Duplicate</span>}
            </label>
          </li>
        ))}
      </ul>
      {busy && (
        <div className="flex flex-col gap-1.5">
          <p role="status" className="small text-fg-secondary">
            Encrypting and uploading: {done} of {chosen.length}
          </p>
          <progress
            aria-label="Import"
            max={chosen.length}
            value={done}
            className="h-1.5 w-full accent-accent"
          />
        </div>
      )}
      <ErrorNote>{error}</ErrorNote>
      <div className="flex justify-end gap-3">
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button busy={busy} disabled={chosen.length === 0} onClick={() => void run()}>
          Import
        </Button>
      </div>
    </Dialog>
  );
}
