import { uuidv7 } from '@mcv/shared';
import type { Folder } from '@mcv/shared/vault';
import {
  Archive,
  CalendarClock,
  Folder as FolderIcon,
  FolderPlus,
  Layers,
  LogOut,
  type LucideIcon,
  Pencil,
  Settings,
  ShieldCheck,
  Star,
  Tag,
  Timer,
  Trash2,
  WandSparkles,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { Dialog } from '../../components/Dialog.tsx';
import { Button, ErrorNote, TextField } from '../../components/ui.tsx';
import { messageOf } from '../../lib/errors.ts';
import { LockChip } from '../auth/LockChip.tsx';
import { useNoBackup } from '../auth/account.ts';
import { useOnlyPasskey } from '../auth/passkeys.ts';
import { signOut } from '../auth/vault-session.ts';
import { scoreOf, useHealth } from '../security/health.ts';
import { ITEM_TYPES, TYPES } from './item-types.ts';
import { inCollection } from './search.ts';
import { changeFolders, folderColor, useVault } from './store.ts';

/** Lists, folders and tags. `onNavigate` closes the menu on small screens. */
export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { items, folders, tamper } = useVault();
  const { health, ready, scores } = useHealth();
  const onlyPasskey = useOnlyPasskey();
  const noBackup = useNoBackup();
  const [editing, setEditing] = useState<Folder | 'new' | null>(null);
  const tags = useMemo(
    () =>
      [
        ...new Set(items.flatMap(({ item }) => (item.trashedAt === undefined ? item.tags : []))),
      ].sort((a, b) => a.localeCompare(b)),
    [items],
  );
  const count = (query: string) => {
    const params = new URLSearchParams(query);
    return items.filter((entry) => inCollection(entry, params)).length;
  };
  const row = (query: string, text: string, icon: LucideIcon) => (
    <Row key={query} to={`/app/vault${query && `?${query}`}`} {...{ text, icon, onNavigate }}>
      <span className="text-[13px] text-fg-secondary tabular-nums">{count(query)}</span>
    </Row>
  );

  return (
    <nav aria-label="Vault" className="flex min-h-full flex-col gap-5 p-3">
      <div className="flex items-center gap-2.5 px-2 pt-1">
        <img src="/favicon.svg" alt="" width={28} height={28} />
        <p className="font-semibold">MyCredVault</p>
      </div>
      <ul>
        {row('', 'All items', Layers)}
        {row('filter=favorites', 'Favourites', Star)}
        {row('filter=expiring', 'Expiring', CalendarClock)}
        {/* Only the types in use, or the tools below would not fit on a small screen. */}
        {ITEM_TYPES.filter((type) => items.some(({ item }) => item.type === type)).map((type) =>
          row(`type=${type}`, TYPES[type].plural, TYPES[type].icon),
        )}
      </ul>
      <section>
        <div className="flex items-center justify-between pl-2">
          <h2 className="text-[13px] font-medium text-fg-secondary">Folders</h2>
          <button
            type="button"
            aria-label="New folder"
            disabled={tamper !== null}
            onClick={() => setEditing('new')}
            className="flex size-9 items-center justify-center rounded-lg text-fg-secondary hover:text-fg disabled:opacity-50"
          >
            <FolderPlus size={18} />
          </button>
        </div>
        <ul>
          {folders.map((folder) => (
            <li key={folder.id} className="group flex items-center">
              <ul className="min-w-0 flex-1">
                {row(`folder=${folder.id}`, folder.name, FolderIcon)}
              </ul>
              <button
                type="button"
                aria-label={`Edit folder ${folder.name}`}
                disabled={tamper !== null}
                onClick={() => setEditing(folder)}
                className="flex size-9 shrink-0 items-center justify-center rounded-lg text-fg-secondary hover:text-fg disabled:opacity-50"
              >
                <Pencil size={15} />
              </button>
            </li>
          ))}
        </ul>
      </section>
      {tags.length > 0 && (
        <section>
          <h2 className="px-2 pb-1 text-[13px] font-medium text-fg-secondary">Tags</h2>
          <ul>{tags.map((tag) => row(String(new URLSearchParams({ tag })), tag, Tag))}</ul>
        </section>
      )}
      <ul>
        <Row to="/app/authenticator" text="Authenticator" icon={Timer} onNavigate={onNavigate} />
        <Row to="/app/generator" text="Generator" icon={WandSparkles} onNavigate={onNavigate} />
        <Row to="/app/security" text="Security" icon={ShieldCheck} onNavigate={onNavigate}>
          {ready && scores.size > 0 && (
            <span className="small font-medium text-accent tabular-nums">
              {scoreOf(health, { onlyPasskey, noBackup })}
            </span>
          )}
        </Row>
      </ul>
      <ul className="mt-auto">
        {row('filter=archive', 'Archive', Archive)}
        {row('filter=trash', 'Trash', Trash2)}
        <Row to="/app/settings" text="Settings" icon={Settings} onNavigate={onNavigate} />
      </ul>
      <div className="flex flex-col gap-1 border-t border-line pt-3">
        <LockChip />
        <Button variant="ghost" onClick={() => void signOut()}>
          <LogOut aria-hidden="true" size={18} /> Sign out
        </Button>
      </div>
      {editing && (
        <FolderDialog
          folder={editing === 'new' ? null : editing}
          color={folderColor(folders.length)}
          onClose={() => setEditing(null)}
        />
      )}
    </nav>
  );
}

type RowProps = {
  to: string;
  text: string;
  icon: LucideIcon;
  onNavigate: (() => void) | undefined;
  children?: React.ReactNode;
};

function Row({ to, text, icon: Icon, onNavigate, children }: RowProps) {
  const { pathname, search } = useLocation();
  const current = to.startsWith('/app/vault')
    ? pathname.startsWith('/app/vault') && `/app/vault${search}` === to
    : pathname.startsWith(to);
  return (
    <li>
      <Link
        to={to}
        aria-current={current ? 'page' : undefined}
        onClick={onNavigate}
        className="flex min-h-10 items-center gap-3 rounded-lg px-2 text-fg-secondary hover:text-fg aria-[current]:bg-accent/12 aria-[current]:text-fg"
      >
        <Icon aria-hidden="true" size={18} strokeWidth={1.75} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate">{text}</span>
        {children}
      </Link>
    </li>
  );
}

type FolderDialogProps = { folder: Folder | null; color: string; onClose: () => void };

function FolderDialog({ folder, color, onClose }: FolderDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const apply = async (change: (folders: Folder[]) => Folder[]) => {
    setBusy(true);
    setError('');
    try {
      await changeFolders(change);
      onClose();
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  };
  return (
    <Dialog title={folder ? 'Edit folder' : 'New folder'} onClose={onClose}>
      <form
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          const name = (new FormData(event.currentTarget).get('name') as string).trim();
          if (!name) return;
          const id = uuidv7();
          void apply((folders) =>
            folder
              ? folders.map((each) => (each.id === folder.id ? { ...each, name } : each))
              : [...folders, { id, name, color }],
          );
        }}
      >
        <TextField
          label="Folder name"
          name="name"
          defaultValue={folder?.name}
          maxLength={50}
          autoComplete="off"
          required
          autoFocus
        />
        <ErrorNote>{error}</ErrorNote>
        <div className="flex flex-wrap justify-end gap-3">
          {folder && (
            <Button
              variant="ghost"
              className="mr-auto"
              title="The items in it are kept"
              onClick={() => void apply((folders) => folders.filter(({ id }) => id !== folder.id))}
            >
              Delete folder, keep items
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={busy}>
            Save folder
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
