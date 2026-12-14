import {
  type CustomField,
  exportSchema,
  type Item,
  itemSchema,
  type ItemType,
} from '@mcv/shared/vault';
import { MAX_ENVELOPE_BYTES, type ImportSource } from '@mcv/shared/vault-api';
import { CryptoError, openExport } from '@mcv/crypto';
import { ApiFailure } from '../../lib/api.ts';
import { parseTotp } from '../authenticator/totp.ts';
import { fromValues, mainSecret, usernameOf, type Values } from '../vault/item-types.ts';
import type { Imported, VaultItem } from '../vault/store.ts';
import { parseCsv } from './csv.ts';

/** Reads exports of other password managers. Everything happens on this device. */

export type Parsed = {
  source: ImportSource;
  entries: Imported[];
  /** Names of entries that could not be read. */
  failed: string[];
};

const wrong = (message: string) => new ApiFailure('VALIDATION', message);
const str = (value: unknown) =>
  typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';

type Extra = Partial<Pick<Item, 'favorite' | 'archived' | 'createdAt'>> & {
  passwordUpdatedAt?: number;
};
/** Label, value, and whether to hide it. */
type Own = [label: string, value: string, hidden?: boolean];

const customFields = (fields: Own[]): CustomField[] =>
  fields
    .filter(([, value]) => value)
    .map(([label, value, hidden]) => ({
      id: crypto.randomUUID(),
      label: label.slice(0, 500),
      kind: hidden ? 'hidden' : 'text',
      value,
    }));

/**
 * One entry. What does not fit the type, such as a card without a number, is kept as a
 * note with its own fields, so nothing is lost. Throws if even that fails.
 */
function make(type: ItemType, values: Values, own: Own[] = [], extra: Extra = {}): Item {
  const title = (values.title ?? '').trim().slice(0, 500) || 'Untitled';
  const rest: Values = { ...values, title };
  const fields = [...own];
  if (rest.totp && !parseTotp(rest.totp)) {
    fields.push(['One-time code', rest.totp, true]);
    rest.totp = '';
  }
  const finish = (item: Item) => {
    // Most of an envelope is the text itself. A little room for the rest.
    if (new TextEncoder().encode(JSON.stringify(item)).length > MAX_ENVELOPE_BYTES - 1024) {
      throw wrong('Too long');
    }
    return itemSchema.parse({ ...item, ...extra });
  };
  try {
    return finish(
      fromValues(type, { ...rest, customFields: JSON.stringify(customFields(fields)) }),
    );
  } catch {
    const { notes = '' } = rest;
    const others = Object.entries(rest).filter(([key]) => key !== 'title' && key !== 'notes');
    const kept = [...others.map(([key, value]): Own => [key, value ?? '', true]), ...fields];
    const json = JSON.stringify(customFields(kept));
    return finish(fromValues('note', { title, notes, customFields: json }));
  }
}

function collect<T>(rows: T[], nameOf: (row: T) => string, read: (row: T) => Imported) {
  const entries: Imported[] = [];
  const failed: string[] = [];
  for (const row of rows) {
    try {
      entries.push(read(row));
    } catch {
      failed.push(nameOf(row) || 'Untitled');
    }
  }
  return { entries, failed };
}
const folderName = (name: string | undefined) => name?.trim().slice(0, 50) || undefined;

// ---- Which kind of file is it ----------------------------------------------

export type FileKind =
  | { kind: 'mcv' }
  | { kind: 'ready'; parsed: Parsed }
  | { kind: 'csv'; rows: string[][]; columns: Columns };

/** CSV files are returned as rows, because the owner may have to say which column is which. */
export function inspect(text: string): FileKind {
  let json: Record<string, unknown> | undefined;
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // Then it should be CSV.
  }
  if (json) {
    if (json.format === 'mcv') return { kind: 'mcv' };
    if (json.app === 'mycredvault') return { kind: 'ready', parsed: fromOwnExport(json) };
    if (json.encrypted === true) {
      throw wrong(
        'This Bitwarden export is encrypted. Export again and choose the format “.json”.',
      );
    }
    if (Array.isArray(json.items)) return { kind: 'ready', parsed: fromBitwarden(json) };
    throw wrong('This JSON file is not from Bitwarden or MyCredVault.');
  }
  const rows = parseCsv(text);
  if (rows.length < 2 || (rows[0]?.length ?? 0) < 2) {
    throw wrong('This file has no entries that can be imported.');
  }
  return { kind: 'csv', rows, columns: guessColumns(rows[0] ?? []) };
}

// ---- Our own files ---------------------------------------------------------

export function openMcv(text: string, passphrase: string): Parsed {
  try {
    return fromOwnExport(openExport(passphrase, text));
  } catch (error) {
    if (!(error instanceof CryptoError)) throw error;
    const locked = error.code === 'DECRYPT_FAILED';
    throw wrong(locked ? 'Wrong passphrase, or the file is damaged.' : error.message);
  }
}

function fromOwnExport(json: unknown): Parsed {
  const file = exportSchema.safeParse(json).data;
  if (!file) throw wrong('This export is damaged.');
  const names = new Map(file.folders.map(({ id, name }) => [id, name]));
  return {
    source: 'mcv',
    ...collect(
      file.items,
      ({ title }) => str(title),
      (item) => ({
        item: itemSchema.parse({ ...item, attachments: [] }),
        folder: folderName(names.get(item.folderId ?? '')),
      }),
    ),
  };
}

// ---- Bitwarden -------------------------------------------------------------

type Json = Record<string, unknown>;
const part = (value: unknown) => (value && typeof value === 'object' ? value : {}) as Json;
const listOf = (value: unknown) => (Array.isArray(value) ? value.map(part) : []);
const dateOf = (value: unknown) => Date.parse(str(value)) || undefined;
const LABELS: Record<string, string> = { ssn: 'SSN', licenseNumber: 'Licence number' };
/** "passportNumber" as "Passport number". */
const label = (key: string) =>
  LABELS[key] ??
  key
    .replace(/([A-Z\d])/g, ' $1')
    .replace(/^./, (c) => c.toUpperCase())
    .replace(/ [A-Z]/g, (c) => c.toLowerCase());

function fromBitwarden(json: Json): Parsed {
  const folders = new Map(listOf(json.folders).map(({ id, name }) => [str(id), str(name)]));
  const read = (entry: Json): Imported => {
    const own = listOf(entry.fields).map((field): Own => [
      str(field.name) || 'Field',
      typeof field.value === 'boolean' ? String(field.value) : str(field.value),
      field.type === 1,
    ]);
    const createdAt = dateOf(entry.creationDate);
    const extra: Extra = { favorite: entry.favorite === true, ...(createdAt && { createdAt }) };
    const values = { title: str(entry.name), notes: str(entry.notes) };
    const all = (source: Json) => [
      ...Object.entries(source).map(([key, value]): Own => [label(key), str(value)]),
      ...own,
    ];
    const item = () => {
      switch (entry.type) {
        case 1: {
          const login = part(entry.login);
          const changedAt = dateOf(login.passwordRevisionDate) ?? createdAt;
          const urls = listOf(login.uris).map(({ uri }) => str(uri));
          return make(
            'login',
            {
              ...values,
              username: str(login.username),
              password: str(login.password),
              totp: str(login.totp),
              urls: urls.join('\n'),
            },
            own,
            { ...extra, ...(login.password && changedAt ? { passwordUpdatedAt: changedAt } : {}) },
          );
        }
        case 3: {
          const card = part(entry.card);
          return make(
            'card',
            {
              ...values,
              holder: str(card.cardholderName),
              number: str(card.number),
              expiry: `${str(card.expMonth)}/${str(card.expYear)}`,
              cvv: str(card.code),
            },
            own,
            extra,
          );
        }
        case 4:
          return make('note', values, all(part(entry.identity)), extra);
        case 5: {
          const key = part(entry.sshKey);
          const keys = { privateKey: str(key.privateKey), publicKey: str(key.publicKey) };
          return make('ssh', { ...values, ...keys }, own, extra);
        }
        default:
          return make('note', values, own, extra);
      }
    };
    return { item: item(), folder: folderName(folders.get(str(entry.folderId))) };
  };
  // Bitwarden marks what is in its trash.
  const live = listOf(json.items).filter(({ deletedDate }) => !deletedDate);
  return { source: 'bitwarden', ...collect(live, ({ name }) => str(name), read) };
}

// ---- CSV -------------------------------------------------------------------

export const COLUMNS = {
  title: 'Name',
  urls: 'Website',
  username: 'Username',
  password: 'Password',
  totp: 'One-time code',
  notes: 'Notes',
  folder: 'Folder',
};
type Column = keyof typeof COLUMNS;
/** Which column of the file holds what. -1 for none. */
export type Columns = Record<Column, number>;

const HEADERS: Record<Column, RegExp> = {
  title: /^(name|title|account|item)$/,
  urls: /^(url|urls|website|web ?site|login_uri|hostname|site)$/,
  username: /^(username|user ?name|user|login|email|login_username|login name)$/,
  password: /^(password|pass|login_password)$/,
  totp: /^(totp|otp|otpauth|otpurl|login_totp|one-time code)$/,
  notes: /^(note|notes|comment|comments|extra)$/,
  folder: /^(folder|group|grouping|category)$/,
};

export function guessColumns(headers: string[]): Columns {
  const clean = headers.map((header) => header.trim().toLowerCase());
  return Object.fromEntries(
    Object.entries(HEADERS).map(([key, pattern]) => [key, clean.findIndex((h) => pattern.test(h))]),
  ) as Columns;
}

export function fromRows([headers = [], ...rows]: string[][], columns: Columns): Parsed {
  const used = new Set(Object.values(columns));
  const cell = (row: string[], column: Column) => row[columns[column]] ?? '';
  const siteOf = (row: string[]) => {
    try {
      return new URL(cell(row, 'urls')).hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  };
  const nameOf = (row: string[]) =>
    cell(row, 'title').trim() || siteOf(row) || cell(row, 'username');
  const read = (row: string[]): Imported => {
    const values: Values = { title: nameOf(row) };
    for (const key of ['urls', 'username', 'password', 'totp', 'notes'] as const) {
      values[key] = cell(row, key);
    }
    // Columns we have no place for are kept, hidden, because nobody knows what is in them.
    const own = headers.flatMap((header, i): Own[] =>
      used.has(i) || !row[i] ? [] : [[header.trim() || 'Field', row[i], true]],
    );
    const isLogin = ['urls', 'username', 'password', 'totp'].some((key) => values[key]);
    const item = make(isLogin ? 'login' : 'note', values, own);
    return { item, folder: folderName(cell(row, 'folder')) };
  };
  const browser = /^(name,)?url,username,password/.test(headers.join().toLowerCase());
  return { source: browser ? 'browser' : 'csv', ...collect(rows, nameOf, read) };
}

// ---- Already in the vault --------------------------------------------------

const identityOf = (item: Item) =>
  JSON.stringify([
    item.type,
    item.title.trim().toLowerCase(),
    usernameOf(item) ?? '',
    mainSecret(item) ?? item.notes ?? '',
  ]);

/** Marks entries that are in the vault, or earlier in the file. */
export function findDuplicates(entries: Imported[], items: VaultItem[]): boolean[] {
  const seen = new Set(
    items.filter(({ item }) => item.trashedAt === undefined).map(({ item }) => identityOf(item)),
  );
  return entries.map(({ item }) => {
    const identity = identityOf(item);
    const known = seen.has(identity);
    seen.add(identity);
    return known;
  });
}
