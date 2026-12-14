import { uuidv7 } from '@mcv/shared';
import { TRASH_DAYS } from '@mcv/shared/vault-api';
import {
  Archive,
  ArchiveRestore,
  Copy,
  CopyPlus,
  ExternalLink,
  Eye,
  EyeOff,
  Pencil,
  RotateCcw,
  Star,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ConfirmDialog } from '../../components/Dialog.tsx';
import { showToast } from '../../components/toast.tsx';
import { Button, BUTTON_BASE, BUTTON } from '../../components/ui.tsx';
import { CLEAR_AFTER_SECONDS, copySecret } from '../../lib/clipboard.ts';
import { messageOf } from '../../lib/errors.ts';
import { withStepUp } from '../auth/vault-session.ts';
import { type Field, formFields, safeUrl, toValues, TYPES } from './item-types.ts';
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

const REVEAL_MS = 20_000;
const dateTime = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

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
  const { search } = useLocation();
  const navigate = useNavigate();
  const readOnly = useVault((state) => state.tamper !== null);
  const folders = useVault((state) => state.folders);
  const [dialog, setDialog] = useState<'trash' | 'forever' | null>(null);
  const trashed = item.trashedAt !== undefined;
  const values = toValues(item);
  const folder = folders.find((each) => each.id === item.folderId);
  const fields = formFields(item.type).filter(
    ({ name }) => values[name] && !['title', 'folderId', 'tags'].includes(name),
  );
  const toList = () => void navigate(`/app/vault${search}`);

  const duplicate = async () => {
    const copyId = uuidv7();
    const now = Date.now();
    const copy = { ...item, title: `${item.title} (copy)`, createdAt: now, updatedAt: now };
    await saveItem(copyId, 0, copy);
    await navigate(`/app/vault/${copyId}${search}`);
    showToast('Duplicated');
  };

  return (
    <article className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-5 sm:p-8">
      <header className="flex items-center gap-4">
        <Monogram item={item} large />
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold tracking-tight break-words">{item.title}</h1>
          <p className="text-[13px] leading-5 text-fg-secondary">
            {[TYPES[item.type].label, folder?.name, ...item.tags.map((tag) => `#${tag}`)]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        {!trashed && (
          <button
            type="button"
            disabled={readOnly}
            aria-pressed={item.favorite}
            aria-label="Favourite"
            onClick={() => void run(() => changeItem(id, { favorite: !item.favorite }))}
            className="flex size-11 shrink-0 items-center justify-center rounded-lg text-fg-secondary hover:text-fg aria-pressed:text-warn disabled:opacity-50"
          >
            <Star size={20} fill={item.favorite ? 'currentColor' : 'none'} />
          </button>
        )}
      </header>

      {fields.length > 0 && (
        <dl className="divide-y divide-line rounded-xl border border-line bg-raised">
          {fields.map((field) => (
            <FieldRow key={field.name} field={field} value={values[field.name] ?? ''} />
          ))}
        </dl>
      )}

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
              <Button variant="secondary" onClick={() => setDialog('trash')}>
                <Trash2 aria-hidden="true" size={18} /> Delete
              </Button>
            </>
          )}
        </div>
      )}

      <footer className="text-[13px] leading-5 text-fg-secondary">
        Encrypted with XChaCha20-Poly1305 · Last edited {dateTime.format(item.updatedAt)} · Version{' '}
        {revision}
      </footer>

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
          The item and its earlier versions will be gone. This cannot be undone, and you may need to
          confirm with your passkey.
        </ConfirmDialog>
      )}
    </article>
  );
}

const DOTS = '••••••••';

/** One value with its actions. Secrets always show 8 dots, so their length stays private. */
function FieldRow({ field, value }: { field: Field; value: string }) {
  const { label, kind, options } = field;
  const secret = kind === 'secret' || kind === 'digits';
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setShown(false), REVEAL_MS);
    return () => clearTimeout(timer);
  }, [shown]);

  const copy = () =>
    run(
      () => copySecret(value),
      () => showToast(`Copied. Clears in ${CLEAR_AFTER_SECONDS} seconds.`),
    );
  let text = options?.[value] ?? value;
  if (kind === 'date') text = value.split('-').reverse().join('/');
  if (kind === 'digits') {
    text = shown ? value.replace(/(.{4})(?=.)/g, '$1 ') : `•••• •••• ${value.slice(-4)}`;
  } else if (secret && !shown) text = DOTS;

  return (
    <div className="flex items-start gap-2 py-2.5 pr-2 pl-4">
      <div className="min-w-0 flex-1 py-1">
        <dt className="text-[13px] leading-5 text-fg-secondary">{label}</dt>
        <dd className={`break-words whitespace-pre-wrap ${secret ? 'font-mono' : ''}`}>
          {kind === 'lines'
            ? value.split('\n').map((line) => <Website key={line} text={line} />)
            : text}
        </dd>
      </div>
      {secret && (
        <IconButton label={`${shown ? 'Hide' : 'Show'} ${label}`} onClick={() => setShown(!shown)}>
          {shown ? <EyeOff size={18} /> : <Eye size={18} />}
        </IconButton>
      )}
      {kind !== 'lines' && (
        <IconButton label={`Copy ${label}`} onClick={() => void copy()}>
          <Copy size={18} />
        </IconButton>
      )}
    </div>
  );
}

function Website({ text }: { text: string }) {
  const url = safeUrl(text);
  if (!url) return <span className="block">{text}</span>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="flex items-center gap-1.5 text-accent underline-offset-4 hover:underline"
    >
      <span className="min-w-0 break-all">{text}</span>
      <ExternalLink aria-label="(opens in a new tab)" size={14} className="shrink-0" />
    </a>
  );
}

function IconButton(props: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={props.label}
      onClick={props.onClick}
      className="flex size-11 shrink-0 items-center justify-center rounded-lg text-fg-secondary hover:bg-overlay hover:text-fg"
    >
      {props.children}
    </button>
  );
}
