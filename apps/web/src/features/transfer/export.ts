import { sealExport } from '@mcv/crypto';
import type { Folder, Item } from '@mcv/shared/vault';
import type { ExportFormat } from '@mcv/shared/vault-api';
import { api } from '../../lib/api.ts';
import { download } from '../../lib/download.ts';
import { withStepUp } from '../auth/vault-session.ts';
import { formFields, shownFields } from '../vault/item-types.ts';
import { useVault } from '../vault/store.ts';
import { toCsv } from './csv.ts';

/** Everything but the trash. Files are not included: they would not fit. */
export function contentOf(items: Item[], folders: Folder[], now: number) {
  return {
    app: 'mycredvault',
    v: 1,
    exportedAt: new Date(now).toISOString(),
    folders: folders.map(({ id, name }) => ({ id, name })),
    items: items
      .filter(({ trashedAt }) => trashedAt === undefined)
      .map((item): Item => ({ ...item, attachments: [] })),
  };
}

const COLUMNS = ['folder', 'type', 'name', 'url', 'username', 'password', 'totp', 'notes'];
const IN_COLUMNS = new Set(['username', 'password', 'urls', 'totp', 'notes']);

/** The columns that browsers and other password managers know, and one for all the rest. */
export function csvOf({ items, folders }: ReturnType<typeof contentOf>): string {
  const names = new Map(folders.map(({ id, name }) => [id, name]));
  return toCsv([
    [...COLUMNS, 'fields'],
    ...items.map((item) => {
      const login = item.type === 'login' ? item : undefined;
      const known = new Set(formFields(item.type).map(({ name }) => name));
      const others = shownFields(item).filter(
        ({ field }) =>
          !(
            known.has(field.name) &&
            (login || field.name === 'notes') &&
            IN_COLUMNS.has(field.name)
          ),
      );
      return [
        names.get(item.folderId ?? '') ?? '',
        item.type,
        item.title,
        login?.urls[0] ?? '',
        login?.username ?? '',
        login?.password ?? '',
        login?.totp ?? '',
        item.notes ?? '',
        [
          ...(login?.urls.slice(1).map((url) => `Website: ${url}`) ?? []),
          ...others.map(({ field, value }) => `${field.label}: ${value}`),
        ].join('\n'),
      ];
    }),
  ]);
}

/** Downloads the vault. The passphrase is only for the encrypted format. */
export async function exportVault(format: ExportFormat, passphrase: string): Promise<void> {
  // First, so that no export is missing from the activity log.
  await withStepUp(() => api('/vault/export/log', { format }));
  const now = Date.now();
  const { items, folders } = useVault.getState();
  const content = contentOf(
    items.map(({ item }) => item),
    folders,
    now,
  );
  const text = {
    mcv: () => sealExport(passphrase, content),
    csv: () => csvOf(content),
    json: () => JSON.stringify(content, null, 2),
  }[format]();
  const day = new Date(now).toLocaleDateString('en-CA'); // YYYY-MM-DD
  download(text, `MyCredVault-${day}.${format}`);
}
