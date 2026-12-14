import {
  ExternalLink,
  KeyRound,
  PackageOpen,
  Plus,
  Search,
  SearchX,
  Star,
  User,
} from 'lucide-react';
import {
  type KeyboardEvent,
  type Ref,
  useDeferredValue,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router';
import { copyAndTell, CopyButton } from '../../components/CopyButton.tsx';
import { Button, EmptyState, INPUT } from '../../components/ui.tsx';
import { ago } from '../../lib/time.ts';
import { type Health, useHealth } from '../security/health.ts';
import { expiryOf } from './expiry.ts';
import {
  isItemType,
  ITEM_TYPES,
  mainSecret,
  safeUrl,
  subtitle,
  TYPES,
  usernameOf,
} from './item-types.ts';
import { Monogram } from './Monogram.tsx';
import { buildIndex, inCollection } from './search.ts';
import { useVault, type VaultItem } from './store.ts';

const FILTERS: Record<string, string> = {
  favorites: 'Favourites',
  expiring: 'Expiring',
  archive: 'Archive',
  trash: 'Trash',
  breached: 'Breached passwords',
  reused: 'Reused passwords',
  weak: 'Weak passwords',
  old: 'Old passwords',
};
const CHIPS: [search: string, text: string][] = [
  ['', 'All'],
  ['?filter=favorites', 'Favourites'],
  ['?filter=expiring', 'Expiring'],
  ...ITEM_TYPES.map((type): [string, string] => [`?type=${type}`, TYPES[type].plural]),
];

function useHeading(params: URLSearchParams): string {
  const folders = useVault((state) => state.folders);
  const type = params.get('type') ?? undefined;
  const folder = params.get('folder');
  const tag = params.get('tag');
  if (isItemType(type)) return TYPES[type].plural;
  if (folder) return folders.find(({ id }) => id === folder)?.name ?? 'Folder';
  if (tag) return `#${tag}`;
  return FILTERS[params.get('filter') ?? ''] ?? 'All items';
}

/** True for the first second after the items appear, for the fade-in. */
function useFresh(ready: boolean): boolean {
  const [fresh, setFresh] = useState(true);
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => setFresh(false), 1000);
    return () => clearTimeout(timer);
  }, [ready]);
  return fresh;
}

type Props = { searchRef: Ref<HTMLInputElement>; onNew: () => void };

export function ItemList({ searchRef, onNew }: Props) {
  const { items, folders, ready, unreadable, tamper } = useVault();
  const health = useHealth((state) => state.health);
  const [params] = useSearchParams();
  const heading = useHeading(params);
  // Not in the address: what the owner searches for should not end up in the history.
  const [typed, setTyped] = useState('');
  const query = useDeferredValue(typed.trim());
  const [byDate, setByDate] = useState(false);
  const fresh = useFresh(ready);

  const search = useMemo(() => buildIndex(items, folders), [items, folders]);
  const visible = useMemo(() => {
    const found = (query ? search(query) : items).filter((entry) =>
      inCollection(entry, params, health),
    );
    // Search results stay in order of relevance.
    return byDate && !query ? found.sort((a, b) => b.item.updatedAt - a.item.updatedAt) : found;
  }, [query, search, items, params, health, byDate]);

  return (
    <section aria-label="Items" className="flex min-h-full flex-col">
      <div className="sticky top-0 z-1 flex flex-col gap-3 border-b border-line bg-base p-3">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search
              aria-hidden="true"
              size={18}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-fg-secondary"
            />
            <input
              ref={searchRef}
              type="search"
              aria-label="Search"
              placeholder="Search"
              autoComplete="off"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              className={`${INPUT} pl-10`}
            />
          </div>
          <Button
            onClick={onNew}
            disabled={tamper !== null}
            title="New item (N)"
            className="max-md:hidden"
          >
            <Plus aria-hidden="true" size={18} /> New
          </Button>
        </div>
        <Chips />
        <div className="flex items-center gap-3">
          <h1 className="truncate font-semibold">{heading}</h1>
          <p role="status" className="small shrink-0 text-fg-secondary">
            {ready ? `${visible.length} ${visible.length === 1 ? 'item' : 'items'}` : 'Decrypting…'}
          </p>
          <select
            aria-label="Sort by"
            value={byDate ? 'date' : 'name'}
            onChange={(event) => setByDate(event.target.value === 'date')}
            className="small ml-auto min-h-8 rounded-lg bg-base text-fg-secondary hover:text-fg"
          >
            <option value="name">Name</option>
            <option value="date">Last edited</option>
          </select>
        </div>
      </div>
      {visible.length > 0 ? (
        <ul className={`p-2 max-md:pb-20 ${fresh ? 'stagger' : ''}`} onKeyDown={moveFocus}>
          {visible.map((entry) => (
            <ItemRow key={entry.id} entry={entry} health={health} />
          ))}
        </ul>
      ) : !ready ? null : query ? (
        <EmptyState icon={SearchX} title="Nothing matches your search." />
      ) : items.length === 0 ? (
        <EmptyState icon={PackageOpen} title="Your vault is empty">
          <p className="text-pretty text-fg-secondary">
            Everything you add is encrypted on this device before it is uploaded.
          </p>
          <Button onClick={onNew} disabled={tamper !== null}>
            Add your first item
          </Button>
          <Link
            to="/app/settings/data"
            className="font-medium text-accent underline-offset-4 hover:underline"
          >
            Import from Bitwarden or your browser
          </Link>
        </EmptyState>
      ) : (
        <EmptyState icon={PackageOpen} title="Nothing here yet." />
      )}
      {unreadable > 0 && (
        <p className="small p-4 text-fg-secondary">
          {unreadable} {unreadable === 1 ? 'item' : 'items'} can’t be shown by this version of the
          app. Reload the page to update it.
        </p>
      )}
    </section>
  );
}

/** The sidebar's lists, for screens without a sidebar. */
function Chips() {
  const { search } = useLocation();
  return (
    <nav aria-label="Lists" className="-mx-3 flex gap-2 overflow-x-auto px-3 py-1 xl:hidden">
      {CHIPS.map(([to, text]) => (
        <Link
          key={text}
          to={`/app/vault${to}`}
          aria-current={search === to ? 'page' : undefined}
          className="small flex min-h-9 shrink-0 items-center rounded-full border border-line px-3.5 font-medium text-fg-secondary aria-[current]:border-accent aria-[current]:bg-accent/12 aria-[current]:text-fg"
        >
          {text}
        </Link>
      ))}
    </nav>
  );
}

const BADGE = { danger: 'bg-danger/12 text-danger', warn: 'bg-warn/12 text-warn' };

/** The most important warning about an item, if there is one. */
function warning({ id, item }: VaultItem, health: Health): [keyof typeof BADGE, string] | null {
  if (health.breached.has(id)) return ['danger', 'Breached'];
  if (health.reused.has(id)) return ['warn', 'Reused'];
  if (health.weak.has(id)) return ['warn', 'Weak'];
  const expiry = expiryOf(item);
  return expiry && [expiry === 'Expired' ? 'danger' : 'warn', expiry];
}

function ItemRow({ entry, health }: { entry: VaultItem; health: Health }) {
  const { id, item } = entry;
  const { search } = useLocation();
  const current = useParams().id === id;
  const [tone, text] = warning(entry, health) ?? [];
  return (
    <li className="row group relative">
      <Link
        to={`/app/vault/${id}${search}`}
        aria-current={current ? 'page' : undefined}
        onKeyDown={(event) => copyKeys(event, entry)}
        className="flex min-h-14 items-center gap-3 rounded-lg px-2 -outline-offset-2 hover:bg-raised aria-[current]:bg-accent/12"
      >
        <Monogram item={item} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{item.title}</span>
          <span className="small block truncate text-fg-secondary">{subtitle(item)}</span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-0.5">
          <span className="flex items-center gap-1.5 text-xs leading-5 text-fg-secondary">
            {item.favorite && (
              <Star
                role="img"
                aria-label="Favourite"
                size={14}
                fill="currentColor"
                className="text-warn"
              />
            )}
            {ago(item.updatedAt)}
          </span>
          {tone && (
            <span className={`rounded-full px-2 text-xs leading-5 font-medium ${BADGE[tone]}`}>
              {text}
            </span>
          )}
        </span>
      </Link>
      <QuickActions entry={entry} />
    </li>
  );
}

const QUICK = 'size-9! rounded-md!';

/** Over a login while a mouse is on it. The keyboard has Ctrl+C and Ctrl+B instead. */
function QuickActions({ entry: { item } }: { entry: VaultItem }) {
  if (item.type !== 'login') return null;
  const { title, username, password } = item;
  const url = safeUrl(item.urls[0] ?? '');
  return (
    <div className="absolute inset-y-1.5 right-1.5 hidden items-center rounded-lg border border-line bg-overlay px-1 pointer-fine:group-hover:flex">
      {username && (
        <CopyButton
          label={`Copy username of ${title}`}
          value={username}
          icon={User}
          className={QUICK}
        />
      )}
      {password && (
        <CopyButton
          label={`Copy password of ${title}`}
          value={password}
          icon={KeyRound}
          className={QUICK}
        />
      )}
      {url && (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open the website of ${title}`}
          title="Open the website"
          className="flex size-9 items-center justify-center rounded-md text-fg-secondary hover:text-fg"
        >
          <ExternalLink aria-hidden="true" size={18} />
        </a>
      )}
    </div>
  );
}

/** Ctrl+C copies the password of the focused row, Ctrl+B its username. */
function copyKeys(event: KeyboardEvent, { item }: VaultItem): void {
  if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
  const key = event.key.toLowerCase();
  const value = key === 'c' ? mainSecret(item) : key === 'b' ? usernameOf(item) : undefined;
  if (!value || getSelection()?.toString()) return;
  event.preventDefault();
  void copyAndTell(value);
}

/** Up and down arrows move through the list. */
function moveFocus(event: KeyboardEvent<HTMLUListElement>): void {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (!step) return;
  const links = [...event.currentTarget.querySelectorAll<HTMLAnchorElement>('li > a')];
  links[links.indexOf(document.activeElement as HTMLAnchorElement) + step]?.focus();
  event.preventDefault();
}
