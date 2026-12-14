import { Download, TriangleAlert } from 'lucide-react';
import { type SubmitEvent, useState } from 'react';
import { Dialog } from '../../components/Dialog.tsx';
import { showToast } from '../../components/toast.tsx';
import { Button, Choice, ErrorNote, TextField } from '../../components/ui.tsx';
import { messageOf } from '../../lib/errors.ts';
import { NewPassword } from '../auth/NewPassword.tsx';
import { exportVault } from './export.ts';

const FORMATS = { mcv: 'Encrypted', csv: 'CSV', json: 'JSON' };
type Format = keyof typeof FORMATS;
const PHRASE = 'NOT ENCRYPTED';

export function ExportSection() {
  const [open, setOpen] = useState(false);
  return (
    <section className="flex flex-col gap-4">
      <h2 className="heading-2">Export</h2>
      <p className="text-pretty text-fg-secondary">
        Keep an encrypted copy of your vault somewhere safe, or take your data elsewhere. Attached
        files are not included: download those from their items.
      </p>
      <Button variant="secondary" className="self-start" onClick={() => setOpen(true)}>
        <Download aria-hidden="true" size={18} /> Export my vault
      </Button>
      {open && <ExportDialog onClose={() => setOpen(false)} />}
    </section>
  );
}

function ExportDialog({ onClose }: { onClose: () => void }) {
  const [format, setFormat] = useState<Format>('mcv');
  const [valid, setValid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const encrypted = format === 'mcv';

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const passphrase = (data.get('password') as string | null) ?? '';
    setError('');
    if (encrypted ? passphrase !== data.get('confirm') : data.get('phrase') !== PHRASE) {
      return setError(encrypted ? "The two passphrases don't match." : `Type ${PHRASE} to go on.`);
    }
    setBusy(true);
    try {
      await exportVault(format, passphrase);
      onClose();
      showToast('Exported. Check your downloads.');
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  };

  return (
    <Dialog title="Export your vault" onClose={onClose}>
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-5">
        <Choice label="Format" options={FORMATS} value={format} onChange={setFormat} />
        {encrypted ? (
          <>
            <p className="text-pretty text-fg-secondary">
              A .mcv file that only this passphrase opens. Choose a different one than your master
              password, and write it down: without it the file is useless.
            </p>
            <NewPassword label="Export passphrase" getEmail={() => ''} onValid={setValid} />
          </>
        ) : (
          <>
            <p className="flex items-start gap-3 rounded-lg border border-danger bg-danger/15 px-4 py-3 text-pretty">
              <TriangleAlert aria-hidden="true" size={20} className="mt-0.5 shrink-0 text-danger" />
              <span>
                <strong>This file is not encrypted.</strong> Anyone who gets it can read every
                password. Delete it as soon as you have used it, also from your downloads.
              </span>
            </p>
            <TextField
              label={`Type ${PHRASE} to confirm`}
              name="phrase"
              autoComplete="off"
              spellCheck={false}
              required
            />
          </>
        )}
        <ErrorNote>{error}</ErrorNote>
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant={encrypted ? 'primary' : 'danger'}
            busy={busy}
            disabled={encrypted && !valid}
          >
            Export
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
