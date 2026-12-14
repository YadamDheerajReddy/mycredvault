import type { Folder } from '@mcv/shared/vault';
import MiniSearch from 'minisearch';
import { type Health, type Problem, PROBLEMS } from '../security/health.ts';
import { expiryOf } from './expiry.ts';
import { subtitle, TYPES } from './item-types.ts';
import type { VaultItem } from './store.ts';

/**
 * Fuzzy search, in memory only. Secrets are left out on purpose: a match would
 * reveal part of them to anyone looking at the screen.
 */
export function buildIndex(items: VaultItem[], folders: Folder[]): (query: string) => VaultItem[] {
  const byId = new Map(items.map((entry) => [entry.id, entry]));
  const folderNames = new Map(folders.map(({ id, name }) => [id, name]));
  const index = new MiniSearch<Record<string, string>>({
    fields: ['title', 'text', 'notes'],
    searchOptions: {
      boost: { title: 3 },
      prefix: true,
      fuzzy: (term) => (term.length > 3 ? 0.2 : false),
      combineWith: 'AND',
    },
  });
  index.addAll(
    items.map(({ id, item }) => {
      const text = [
        subtitle(item),
        TYPES[item.type].label,
        folderNames.get(item.folderId ?? '') ?? '',
        ...item.tags,
        ...(item.type === 'login' ? item.urls : []),
        ...(item.type === 'identity' ? [item.fullName] : []),
        ...(item.type === 'card' ? [item.holder] : []),
        // Not the values: some of them are secret.
        ...item.customFields.map(({ label }) => label),
      ];
      return { id, title: item.title, text: text.join(' '), notes: item.notes ?? '' };
    }),
  );
  return (query) => index.search(query).flatMap((result) => byId.get(result.id as string) ?? []);
}

/** The lists in the sidebar, from the address: ?type= &folder= &tag= &filter= */
export function inCollection(
  { id, item }: VaultItem,
  params: URLSearchParams,
  health?: Health,
): boolean {
  const filter = params.get('filter');
  if ((item.trashedAt !== undefined) !== (filter === 'trash')) return false;
  if (filter === 'trash') return true;
  if (item.archived !== (filter === 'archive')) return false;
  const problem = PROBLEMS.find((each): each is Problem => each === filter);
  if (problem && !health?.[problem].has(id)) return false;
  const [type, folder, tag] = [params.get('type'), params.get('folder'), params.get('tag')];
  return (
    (filter !== 'favorites' || item.favorite) &&
    (filter !== 'expiring' || expiryOf(item) !== null) &&
    (!type || item.type === type) &&
    (!folder || item.folderId === folder) &&
    (!tag || item.tags.includes(tag))
  );
}
