import { RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Dialog } from '../../components/Dialog.tsx';
import { showToast } from '../../components/toast.tsx';
import { Button, ErrorNote } from '../../components/ui.tsx';
import { messageOf } from '../../lib/errors.ts';
import { dateTime } from '../../lib/time.ts';
import { FieldRow } from './FieldRow.tsx';
import { formFields, shownFields, toValues } from './item-types.ts';
import { loadHistory, type OldVersion, restoreVersion, useVault, type VaultItem } from './store.ts';

/** The last 10 versions of an item. */
export function HistoryDialog({ entry, onClose }: { entry: VaultItem; onClose: () => void }) {
  const { id, item } = entry;
  const readOnly = useVault((state) => state.tamper !== null);
  const [versions, setVersions] = useState<OldVersion[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    loadHistory(id).then(setVersions, (failure: unknown) => setError(messageOf(failure)));
  }, [id]);

  const now = toValues(item);
  const changes = (old: OldVersion) => {
    const before = toValues(old.item);
    return formFields(item.type)
      .filter(({ name }) => before[name] !== now[name])
      .map(({ label }) => label);
  };
  const restore = async (old: OldVersion) => {
    setBusy(true);
    setError('');
    try {
      await restoreVersion(id, old.item);
      onClose();
      showToast('Restored. The version before is in the history.');
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  };

  return (
    <Dialog title="Earlier versions" wide onClose={onClose}>
      <p className="text-pretty text-fg-secondary">
        The last 10 versions are kept, encrypted like the item itself.
      </p>
      <ErrorNote>{error}</ErrorNote>
      {versions?.length === 0 && <p>There are no earlier versions.</p>}
      {!versions && !error && <p role="status">Decrypting…</p>}
      <ul className="flex flex-col gap-3">
        {versions?.map((old) => (
          <li key={old.revision}>
            <details className="card bg-base">
              <summary className="cursor-pointer rounded-xl px-4 py-3">
                <span className="font-medium">
                  Version {old.revision} · {dateTime.format(old.item.updatedAt)}
                </span>
                <span className="small block text-fg-secondary">
                  {changes(old).length > 0
                    ? `Different now: ${changes(old).join(', ')}`
                    : 'The same content as now'}
                </span>
              </summary>
              <dl className="divide-y divide-line border-t border-line">
                <FieldRow
                  field={{ name: 'title', label: 'Title', kind: 'text' }}
                  value={old.item.title}
                />
                {shownFields(old.item).map(({ field, value }) => (
                  <FieldRow key={field.name} field={field} value={value} />
                ))}
              </dl>
              {!readOnly && (
                <div className="border-t border-line p-3">
                  <Button variant="secondary" busy={busy} onClick={() => void restore(old)}>
                    <RotateCcw aria-hidden="true" size={18} /> Restore this version
                  </Button>
                </div>
              )}
            </details>
          </li>
        ))}
      </ul>
      <Button variant="secondary" onClick={onClose} className="self-end">
        Close
      </Button>
    </Dialog>
  );
}
