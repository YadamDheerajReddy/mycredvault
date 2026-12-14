import { Menu, Plus, Search, Star } from 'lucide-react';
import { type KeyboardEvent, type Ref, useDeferredValue, useMemo, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router';
import { Button, INPUT } from '../../components/ui.tsx';
import { isItemType, subtitle, TYPES } from './item-types.ts';
import { Monogram } from './Monogram.tsx';
import { buildIndex, inCollection } from './search.ts';
import { useVault, type VaultItem } from './store.ts';

const FILTERS: Record<string, string> = {
  favorites: 'Favourites',
  archive: 'Archive',
  trash: 'Trash',
};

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

type Props = {
  searchRef: Ref<HTMLInputElement>;
  onNew: () => void;
  onMenu: () => void;
};

export function ItemList({ searchRef, onNew, onMenu }: Props) {
  const { items, folders, ready, unreadable, tamper } = useVault();
  const [params] = useSearchParams();
  const heading = useHeading(params);
  // Not in the address: what the owner searches for should not end up in the history.
  const [typed, setTyped] = useState('');
  const query = useDeferredValue(typed.trim());

  const search = useMemo(() => buildIndex(items, folders), [items, folders]);
  const visible = useMemo(
    () => (query ? search(query) : items).filter((entry) => inCollection(entry, params)),
    [query, search, items, params],
  );

  return (
    <section aria-label="Items" className="flex min-h-full flex-col">
      <div className="sticky top-0 z-1 flex flex-col gap-3 border-b border-line bg-base p-3">
        <div className="flex gap-2">
          <Button variant="secondary" className="lg:hidden" aria-label="Menu" onClick={onMenu}>
            <Menu size={18} />
          </Button>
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
          <Button onClick={onNew} disabled={tamper !== null} title="New item (N)">
            <Plus aria-hidden="true" size={18} /> New
          </Button>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="truncate font-semibold">{heading}</h1>
          <p role="status" className="shrink-0 text-[13px] text-fg-secondary">
            {ready ? `${visible.length} ${visible.length === 1 ? 'item' : 'items'}` : 'Decrypting…'}
          </p>
        </div>
      </div>
      {visible.length > 0 ? (
        <ul className="p-2" onKeyDown={moveFocus}>
          {visible.map((entry) => (
            <ItemRow key={entry.id} entry={entry} />
          ))}
        </ul>
      ) : (
        ready && (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center text-fg-secondary">
            {query ? (
              <p>Nothing matches your search.</p>
            ) : items.length === 0 ? (
              <>
                <p className="text-pretty">
                  Your vault is empty. Everything you add is encrypted on this device before it is
                  uploaded.
                </p>
                <Button onClick={onNew} disabled={tamper !== null}>
                  Add your first item
                </Button>
              </>
            ) : (
              <p>Nothing here yet.</p>
            )}
          </div>
        )
      )}
      {unreadable > 0 && (
        <p className="p-4 text-[13px] leading-5 text-fg-secondary">
          {unreadable} {unreadable === 1 ? 'item' : 'items'} can’t be shown by this version of the
          app. Reload the page to update it.
        </p>
      )}
    </section>
  );
}

function ItemRow({ entry: { id, item } }: { entry: VaultItem }) {
  const { search } = useLocation();
  const current = useParams().id === id;
  return (
    <li className="row">
      <Link
        to={`/app/vault/${id}${search}`}
        aria-current={current ? 'page' : undefined}
        className="flex min-h-14 items-center gap-3 rounded-lg px-2 -outline-offset-2 hover:bg-raised aria-[current]:bg-accent/12"
      >
        <Monogram item={item} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{item.title}</span>
          <span className="block truncate text-[13px] leading-5 text-fg-secondary">
            {subtitle(item)}
          </span>
        </span>
        {item.favorite && (
          <Star aria-label="Favourite" size={14} fill="currentColor" className="text-warn" />
        )}
      </Link>
    </li>
  );
}

/** Up and down arrows move through the list. */
function moveFocus(event: KeyboardEvent<HTMLUListElement>): void {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (!step) return;
  const links = [...event.currentTarget.querySelectorAll('a')];
  links[links.indexOf(document.activeElement as HTMLAnchorElement) + step]?.focus();
  event.preventDefault();
}
