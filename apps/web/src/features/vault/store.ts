import { type EncryptedItem, type KeyRing, TamperError, type TamperReason } from '@mcv/crypto';
import { uuidv7 } from '@mcv/shared';
import { type Folder, type Item, type Payload, payloadSchema } from '@mcv/shared/vault';
import {
  type BatchBody,
  MAX_ENVELOPE_BYTES,
  MAX_OPS,
  type SyncedItem,
  type SyncResult,
  type TamperReport,
  TRASH_MS,
  type VaultOp,
} from '@mcv/shared/vault-api';
import { create } from 'zustand';
import { api, ApiFailure } from '../../lib/api.ts';
import { messageOf } from '../../lib/errors.ts';
import { recall, remember } from '../../lib/local-store.ts';

/**
 * The decrypted vault. It lives only in this module's memory, from unlock to lock.
 * Uses the KeyRing that vault-session.ts opens, but never sees a key itself.
 */

export type VaultItem = { id: string; revision: number; item: Item };

type State = {
  /** False until the first download has been checked. */
  ready: boolean;
  items: VaultItem[];
  folders: Folder[];
  /** Items this version of the app does not understand. They are kept as they are. */
  unreadable: number;
  /** Set when the server's copy is not what the owner's devices signed. Editing stops. */
  tamper: TamperReason | null;
  /** Why the last download failed. */
  syncError: string;
};
const EMPTY: State = {
  ready: false,
  items: [],
  folders: [],
  unreadable: 0,
  tamper: null,
  syncError: '',
};
export const useVault = create<State>(() => EMPTY);

type Stored = SyncedItem & { envelopeHash: string; payload: Payload | null };
type Vault = {
  ring: KeyRing;
  userId: string;
  revision: number;
  /** The newest revision this device has ever seen. The server may not go below it. */
  lastSeen: number;
  stored: Map<string, Stored>;
  tampered: boolean;
};
let vault: Vault | undefined;

/** Another device changed the item first. `latest` is null if it deleted the item. */
export class EditConflict extends Error {
  readonly latest: VaultItem | null;
  constructor(latest: VaultItem | null) {
    super('This item was changed on another device.');
    this.name = 'EditConflict';
    this.latest = latest;
  }
}

// ---- Lifecycle -------------------------------------------------------------

export async function open(ring: KeyRing, userId: string): Promise<void> {
  const opened: Vault = {
    ring,
    userId,
    revision: 0,
    lastSeen: 0,
    stored: new Map(),
    tampered: false,
  };
  vault = opened;
  useVault.setState(EMPTY, true);
  const known = Number((await recall(`revision:${userId}`)) ?? 0);
  opened.lastSeen = Math.max(opened.lastSeen, known);
  if (vault !== opened) return;
  await sync();
  await purgeExpired().catch(() => undefined); // tried again at the next unlock
}

/** Forgets everything. With `keepDraft`, an unsaved form survives as ciphertext. */
export function close(keepDraft: boolean): void {
  if (!keepDraft) draft = undefined;
  else if (vault?.ring.unlocked) {
    const form = readForm?.();
    if (form) {
      draft = vault.ring.encryptItem({ id: form.id, revision: form.base + 1, payload: form });
    }
  }
  vault = undefined;
  useVault.setState(EMPTY, true);
}

/** Tasks run one after the other, so each starts from the result of the one before. */
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(task: (current: Vault) => Promise<T>): Promise<T> {
  const current = vault;
  const run = queue.then(() => {
    if (!current) throw locked();
    stillOpen(current);
    return task(current);
  });
  queue = run.catch(() => undefined);
  return run;
}
const locked = () => new ApiFailure('LOCKED', 'The vault is locked.');

/** Call after every wait: the vault may have been locked in the meantime. */
function stillOpen(current: Vault): void {
  if (vault !== current) throw locked();
}

function publish({ stored }: Vault): void {
  const items: VaultItem[] = [];
  let folders: Folder[] = [];
  let unreadable = 0;
  for (const { id, revision, payload } of stored.values()) {
    if (!payload) unreadable++;
    else if (payload.type === '_folders') folders = payload.folders;
    else items.push({ id, revision, item: payload });
  }
  items.sort((a, b) => a.item.title.localeCompare(b.item.title));
  folders = folders.toSorted((a, b) => a.name.localeCompare(b.name));
  useVault.setState({ ready: true, items, folders, unreadable, syncError: '' });
}

function reached(current: Vault, revision: number): void {
  current.revision = revision;
  current.lastSeen = revision;
  void remember(`revision:${current.userId}`, String(revision));
}

// ---- Download --------------------------------------------------------------

/** Fetches what changed. Never throws: problems are shown through the state. */
export async function sync(): Promise<void> {
  const current = vault;
  try {
    await inTurn(pull);
  } catch (error) {
    if (current && vault === current) useVault.setState({ syncError: messageOf(error) });
  }
}

async function pull(current: Vault): Promise<void> {
  if (current.tampered) return;
  const { items, manifest, vaultRevision } = await download(current);
  const nothingNew = vaultRevision === current.revision && !manifest && items.length === 0;
  if (nothingNew && current.revision > 0) {
    publish(current);
    return;
  }
  const received = items.map((item): Stored => ({
    ...item,
    envelopeHash: '', // filled in from the manifest, once that is verified
    payload: decrypt(current.ring, item),
  }));
  try {
    current.stored = verified(current, received, manifest, vaultRevision);
    reached(current, vaultRevision);
  } catch (error) {
    if (!(error instanceof TamperError)) throw error;
    current.tampered = true;
    // Show what can be read, so the owner is not cut off from their data.
    if (current.stored.size === 0) {
      current.stored = new Map(received.map((item) => [item.id, item]));
    }
    useVault.setState({ tamper: error.reason });
    const report: TamperReport = {
      reason: error.reason,
      expected: current.lastSeen,
      actual: vaultRevision,
    };
    void api('/vault/tamper', report).catch(() => undefined);
  }
  publish(current);
}

/** All pages of one vault revision. Starts again if the vault changes in between. */
async function download(current: Vault): Promise<Omit<SyncResult, 'next'>> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const items: SyncedItem[] = [];
    let cursor: { since: number; after?: string } | null = { since: current.revision };
    let revision: number | undefined;
    while (cursor) {
      const after: string = cursor.after ? `&after=${cursor.after}` : '';
      const page: SyncResult = await api(`/vault/sync?since=${cursor.since}${after}`);
      stillOpen(current);
      revision ??= page.vaultRevision;
      if (page.vaultRevision !== revision) break;
      items.push(...page.items);
      cursor = page.next;
      if (!cursor) return { items, manifest: page.manifest, vaultRevision: revision };
    }
  }
  throw tooBusy();
}
const tooBusy = () =>
  new ApiFailure('CONFLICT', 'Your vault is changing on another device. Try again.');

function decrypt(ring: KeyRing, item: SyncedItem): Payload | null {
  try {
    return payloadSchema.safeParse(ring.decryptItem(item)).data ?? null;
  } catch {
    return null;
  }
}

/** The vault after the download, or a TamperError if the owner did not sign exactly this. */
function verified(
  current: Vault,
  received: Stored[],
  signed: SyncResult['manifest'],
  vaultRevision: number,
): Map<string, Stored> {
  if (!signed) {
    // Only a vault that was never written to has no manifest.
    if (current.lastSeen > 0 || vaultRevision > 0) throw new TamperError('rollback');
    if (received.length > 0) throw new TamperError('item_unexpected');
    return new Map();
  }
  const all = new Map(current.stored);
  // Items deleted for good on another device are gone from the manifest. Reading it
  // before the check is safe: a forged one fails the signature below.
  const listed = idsIn(signed.manifest);
  for (const id of all.keys()) if (!listed.has(id)) all.delete(id);
  for (const item of received) all.set(item.id, item);

  const manifest = current.ring.verifyManifest(signed, [...all.values()], current.lastSeen);
  if (manifest.revision !== vaultRevision) throw new TamperError('rollback');
  for (const [id, , envelopeHash] of manifest.items) {
    const item = all.get(id);
    if (item) all.set(id, { ...item, envelopeHash });
  }
  return all;
}

function idsIn(manifest: string): Set<unknown> {
  try {
    return new Set((JSON.parse(manifest) as { items: unknown[][] }).items.map(([id]) => id));
  } catch {
    return new Set();
  }
}

// ---- Changes ---------------------------------------------------------------

/** `payload: null` deletes the item for good. */
type Change = { id: string; payload: Payload | null };

/**
 * Encrypts and uploads changes together with a newly signed manifest. If another
 * device was faster, downloads its changes and asks `plan` again.
 */
function commit(plan: (stored: ReadonlyMap<string, Stored>) => Change[]): Promise<void> {
  return inTurn(async (current) => {
    for (let attempt = 0; attempt < 5; attempt++) {
      if (current.tampered) {
        throw new ApiFailure('CONFLICT', 'Editing is off because the integrity check failed.');
      }
      const changes = plan(current.stored);
      if (changes.length === 0) return;
      const { body, stored } = prepare(current, changes);
      try {
        await api('/vault/batch', body);
      } catch (error) {
        stillOpen(current);
        if (!(error instanceof ApiFailure) || error.code !== 'CONFLICT') throw error;
        await pull(current);
        continue;
      }
      stillOpen(current);
      current.stored = stored;
      reached(current, body.baseRevision + 1);
      publish(current);
      return;
    }
    throw tooBusy();
  });
}

function prepare({ ring, revision, stored }: Vault, changes: Change[]) {
  const after = new Map(stored);
  const ops = changes.map(({ id, payload }): VaultOp => {
    if (!payload) {
      after.delete(id);
      return { op: 'delete', id };
    }
    const old = stored.get(id);
    const { envelopeSize, ...sealed } = ring.encryptItem({
      id,
      revision: (old?.revision ?? 0) + 1,
      payload,
      ...(old && { wrappedKey: old.wrappedKey }),
    });
    if (envelopeSize > MAX_ENVELOPE_BYTES) {
      throw new ApiFailure('VALIDATION', 'This item is too long. Shorten the notes.');
    }
    after.set(id, { ...sealed, payload });
    const trashed = payload.type !== '_folders' && payload.trashedAt !== undefined;
    return { op: 'put', ...sealed, trashed };
  });
  const signed = ring.signManifest(revision + 1, [...after.values()]);
  const body: BatchBody = { baseRevision: revision, ops, ...signed };
  return { body, stored: after };
}

/** Saves a form that was opened at revision `base` (0 for a new item). */
export const saveItem = (id: string, base: number, item: Item): Promise<void> =>
  commit((stored) => {
    const old = stored.get(id);
    if ((old?.revision ?? 0) === base) return [{ id, payload: item }];
    if (!old?.payload || old.payload.type === '_folders') throw new EditConflict(null);
    // Saved before, but the answer got lost on the way.
    if (sameContent(old.payload, item)) return [];
    throw new EditConflict({ id, revision: old.revision, item: old.payload });
  });

/** A small change that fits whatever the latest version is, such as a favourite star. */
export const changeItem = (id: string, change: Partial<Item>): Promise<void> =>
  commit((stored) => {
    const payload = stored.get(id)?.payload;
    if (!payload || payload.type === '_folders') return [];
    return [{ id, payload: { ...payload, ...change } as Item }];
  });

export const moveToTrash = (id: string) => changeItem(id, { trashedAt: Date.now() });
export const restoreItem = (id: string) => changeItem(id, { trashedAt: undefined });

/** For good. The server asks for a passkey: wrap this in `withStepUp`. */
export const deleteForever = (ids: string[]): Promise<void> =>
  commit((stored) => ids.filter((id) => stored.has(id)).map((id) => ({ id, payload: null })));

/** The browser does this, not the server, because every change must be signed. */
async function purgeExpired(): Promise<void> {
  const limit = Date.now() - TRASH_MS;
  const expired = useVault
    .getState()
    .items.filter(({ item }) => item.trashedAt !== undefined && item.trashedAt < limit)
    .slice(0, MAX_OPS);
  if (expired.length > 0) await deleteForever(expired.map(({ id }) => id));
}

export function changeFolders(change: (folders: Folder[]) => Folder[]): Promise<void> {
  const newId = uuidv7();
  return commit((stored) => {
    const old = [...stored.values()].find(({ payload }) => payload?.type === '_folders');
    const before = old?.payload?.type === '_folders' ? old.payload : undefined;
    const folders = change(before?.folders ?? []);
    return [{ id: old?.id ?? newId, payload: { ...before, schema: 1, type: '_folders', folders } }];
  });
}

const TIMES = new Set(['createdAt', 'updatedAt', 'passwordUpdatedAt']);
function sameContent(a: Item, b: Item): boolean {
  const [left, right] = [a, b] as Record<string, unknown>[];
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(
    (key) => TIMES.has(key) || JSON.stringify(left?.[key]) === JSON.stringify(right?.[key]),
  );
}

// ---- Unsaved forms ---------------------------------------------------------

/**
 * The vault can lock while a form is open, for example when the owner switches to
 * another tab to use a password they just generated. Without this it would be lost.
 */
export type Draft = { path: string; id: string; base: number; values: Record<string, string> };
let draft: EncryptedItem | undefined;
let readForm: (() => Draft | null) | undefined;

/** The open editor registers here. Returns a function that unregisters it. */
export function watchForm(read: () => Draft | null): () => void {
  readForm = read;
  return () => {
    if (readForm === read) readForm = undefined;
  };
}

/** The form that was open on this page when the vault locked. */
export function peekDraft(path: string): Draft | null {
  if (!draft || !vault) return null;
  const saved = vault.ring.decryptItem(draft) as Draft;
  return saved.path === path ? saved : null;
}
export function dropDraft(): void {
  draft = undefined;
}
