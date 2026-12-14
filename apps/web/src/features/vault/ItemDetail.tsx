import { uuidv7 } from '@mcv/shared';
import { TRASH_DAYS } from '@mcv/shared/vault-api';
import {
  Archive,
  ArchiveRestore,
  CalendarClock,
  CopyPlus,
  History,
  Pencil,
  RotateCcw,
  ScanEye,
  Star,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ConfirmDialog } from '../../components/Dialog.tsx';
import { showToast } from '../../components/toast.tsx';
import { Shimmer } from '../../components/Shimmer.tsx';
import { StrengthMeter } from '../../components/StrengthMeter.tsx';
import { Button, BUTTON, BUTTON_BASE, IconButton } from '../../components/ui.tsx';
import { messageOf } from '../../lib/errors.ts';
import { dateTime } from '../../lib/time.ts';
import { withStepUp } from '../auth/vault-session.ts';
import { useHealth } from '../security/health.ts';
import { CardVisual } from './CardVisual.tsx';
import { expiryOf } from './expiry.ts';
import { Attachments } from './Attachments.tsx';
import { FieldRow } from './FieldRow.tsx';
import { HistoryDialog } from './HistoryDialog.tsx';
import { shownFields, TYPES } from './item-types.ts';
import { Monogram } from './Monogram.tsx';
import {
  changeItem,
  deleteForever,
  moveToTrash,
  restoreItem,
  saveItem,
  useVault,
  type VaultItem,
} from './store.ts';
import { XRay } from './XRay.tsx';

/** Runs a change and reports the result as a toast. */
async function run(action: () => Promise<void>, done?: () => void): Promise<void> {
  try {
    await action();
    done?.();
  } catch (failure) {
    showToast(messageOf(failure));
  }
}

/** /app/vault/:id */
export function ItemDetail() {
  const { id } = useParams();
  const ready = useVault((state) => state.ready);
  const entry = useVault((state) => state.items.find((item) => item.id === id));
  if (!ready) return null;
  if (!entry) return <p className="p-6 text-fg-secondary">This item is no longer in your vault.</p>;
  return <Detail key={entry.id} entry={entry} />;
}

function Detail({ entry }: { entry: VaultItem }) {
  const { id, revision, item } = entry;
  const location = useLocation();
  const { search } = location;
  const saved = (location.state as { saved?: boolean } | null)?.saved === true;
  const navigate = useNavigate();
  const readOnly = useVault((state) => state.tamper !== null);
  const folders = useVault((state) => state.folders);
  const [dialog, setDialog] = useState<'trash' | 'forever' | 'history' | null>(null);
  const [xray, setXray] = useState(false);
  const score = useHealth(({ scores }) => scores.get(id));
  const expiry = expiryOf(item);
  const trashed = item.trashedAt !== undefined;
  const folder = folders.find((each) => each.id === item.folderId);
  const fields = shownFields(item);
  const toList = () => void navigate(`/app/vault${search}`);

  const duplicate = async () => {
    const copyId = uuidv7();
    const now = Date.now();
    // The files belong to the original.
    const copy = { ...item, title: `${item.title} (copy)`, attachments: [] };
    await saveItem(copyId, 0, { ...copy, createdAt: now, updatedAt: now });
    await navigate(`/app/vault/${copyId}${search}`);
    showToast('Duplicated');
  };

  return (
    <article
      className={`@container mx-auto flex w-full flex-col gap-6 p-5 motion-safe:animate-rise sm:p-8 ${xray ? 'max-w-6xl' : 'max-w-2xl'}`}
    >
      <header className="flex items-center gap-4">
        <Monogram item={item} large />
        <div className="min-w-0 flex-1">
          <h1 className="heading-2 tracking-tight break-words">
            <Shimmer text={item.title} on={saved} />
          </h1>
          <p className="text-[13px] leading-5 text-fg-secondary">
            {[TYPES[item.type].label, folder?.name, ...item.tags.map((tag) => `#${tag}`)]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {expiry && (
            <p
              className={`small mt-1 flex items-center gap-1.5 font-medium ${expiry === 'Expired' ? 'text-danger' : 'text-warn'}`}
            >
              <CalendarClock aria-hidden="true" size={14} /> {expiry}
            </p>
          )}
        </div>
        {!trashed && (
          <IconButton
            label="Favourite"
            disabled={readOnly}
            aria-pressed={item.favorite}
            onClick={() => void run(() => changeItem(id, { favorite: !item.favorite }))}
            className="aria-pressed:text-warn"
          >
            <Star size={20} fill={item.favorite ? 'currentColor' : 'none'} />
          </IconButton>
        )}
      </header>

      <div className={xray ? 'grid grid-cols-1 items-start gap-5 @xl:grid-cols-2' : 'contents'}>
        <div className="flex min-w-0 flex-col gap-5">
          {xray && <h2 className="font-semibold text-accent">What you see</h2>}
          {item.type === 'card' && <CardVisual card={item} />}
          {fields.length > 0 && (
            <dl className="card divide-y divide-line">
              {fields.map(({ field, value }) => (
                <FieldRow key={field.name} field={field} value={value} shimmer={saved}>
                  {field.name === 'password' && score !== undefined && (
                    <div className="max-w-72 pt-2">
                      <StrengthMeter score={score} />
                    </div>
                  )}
                </FieldRow>
              ))}
            </dl>
          )}
        </div>
        {xray && <XRay id={id} revision={revision} />}
      </div>

      <Attachments itemId={id} ids={item.attachments} readOnly={readOnly || trashed} />

      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          {trashed ? (
            <>
              <Button
                onClick={() =>
                  void run(
                    () => restoreItem(id),
                    () => showToast('Restored'),
                  )
                }
              >
                <RotateCcw aria-hidden="true" size={18} /> Restore
              </Button>
              <Button variant="danger" onClick={() => setDialog('forever')}>
                <Trash2 aria-hidden="true" size={18} /> Delete forever
              </Button>
            </>
          ) : (
            <>
              <Link
                to={`/app/vault/${id}/edit${search}`}
                className={`${BUTTON_BASE} ${BUTTON.primary}`}
              >
                <Pencil aria-hidden="true" size={18} /> Edit
              </Link>
              <Button variant="secondary" onClick={() => void run(duplicate)}>
                <CopyPlus aria-hidden="true" size={18} /> Duplicate
              </Button>
              <Button
                variant="secondary"
                onClick={() =>
                  void run(
                    () => changeItem(id, { archived: !item.archived }),
                    () => showToast(item.archived ? 'Moved out of the archive' : 'Archived'),
                  )
                }
              >
                {item.archived ? (
                  <ArchiveRestore aria-hidden="true" size={18} />
                ) : (
                  <Archive aria-hidden="true" size={18} />
                )}
                {item.archived ? 'Unarchive' : 'Archive'}
              </Button>
              {revision > 1 && (
                <Button variant="secondary" onClick={() => setDialog('history')}>
                  <History aria-hidden="true" size={18} /> History
                </Button>
              )}
              <Button variant="secondary" onClick={() => setDialog('trash')}>
                <Trash2 aria-hidden="true" size={18} /> Delete
              </Button>
            </>
          )}
        </div>
      )}

      <footer className="flex flex-wrap items-center justify-between gap-3">
        <p className="small text-fg-secondary">
          Encrypted with XChaCha20-Poly1305 · Last edited {dateTime.format(item.updatedAt)} ·
          Version {revision}
        </p>
        <button
          type="button"
          aria-pressed={xray}
          onClick={() => setXray(!xray)}
          className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line px-4 font-medium text-violet transition-colors hover:border-violet aria-pressed:border-violet aria-pressed:bg-violet/12"
        >
          <ScanEye aria-hidden="true" size={18} /> X-Ray
        </button>
      </footer>

      {dialog === 'history' && <HistoryDialog entry={entry} onClose={() => setDialog(null)} />}
      {dialog === 'trash' && (
        <ConfirmDialog
          title="Move this item to the trash?"
          action="Move to trash"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await moveToTrash(id);
            toList();
            showToast('Moved to the trash', {
              label: 'Undo',
              run: () => void run(() => restoreItem(id)),
            });
          }}
        >
          You can restore it for {TRASH_DAYS} days. After that it is deleted for good.
        </ConfirmDialog>
      )}
      {dialog === 'forever' && (
        <ConfirmDialog
          title="Delete this item forever?"
          action="Delete forever"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await withStepUp(() => deleteForever([id]));
            toList();
            showToast('Deleted');
          }}
        >
          The item, its files and its earlier versions will be gone. This cannot be undone, and you
          may need to confirm with your passkey.
        </ConfirmDialog>
      )}
    </article>
  );
}
