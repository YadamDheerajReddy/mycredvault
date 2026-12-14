import type { WrappedKeys } from '@mcv/crypto';
import { uuidv7 } from '@mcv/shared';
import type { Item, ItemOf } from '@mcv/shared/vault';
import type { BatchBody, SyncedItem, SyncResult, TamperReport } from '@mcv/shared/vault-api';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const USER = uuidv7();
const EXPORT_KEY = new Uint8Array(64).fill(7);
const DAY = 24 * 60 * 60_000;

type Row = SyncedItem & { vaultRevision: number; trashed: boolean };
/** A server that follows the rules of apps/api/src/routes/vault.ts until told otherwise. */
let server: {
  revision: number;
  rows: Map<string, Row>;
  manifest: SyncResult['manifest'];
  sent: string[];
  reports: TamperReport[];
  /** Runs before the next write is handled. */
  beforeWrite?: (() => Promise<void> | void) | undefined;
  /** Stores the next write but loses the answer. */
  dropAnswer?: boolean;
  /** Changes what the next downloads contain. */
  lie?: ((result: SyncResult) => SyncResult) | undefined;
};
let keys: WrappedKeys;

const answer = (data: object) => Response.json({ ok: true, data });
const refuse = (code: string) =>
  Response.json({ ok: false, error: { code, message: code } }, { status: 409 });

vi.stubGlobal('fetch', async (url: string, init?: { body?: string }) => {
  const { pathname, searchParams } = new URL(url, 'http://localhost');
  if (init?.body) server.sent.push(init.body);
  if (pathname === '/api/vault/tamper') {
    server.reports.push(JSON.parse(init?.body ?? '') as TamperReport);
    return answer({});
  }
  if (pathname === '/api/vault/sync') {
    const since = Number(searchParams.get('since'));
    const result: SyncResult = {
      vaultRevision: server.revision,
      items: [...server.rows.values()]
        .filter((row) => row.vaultRevision > since)
        .map(({ id, revision, wrappedKey, envelope }) => ({ id, revision, wrappedKey, envelope })),
      manifest: since === server.revision ? null : server.manifest,
      next: null,
    };
    return answer(server.lie?.(result) ?? result);
  }
  const { baseRevision, ops, manifest, signature } = JSON.parse(init?.body ?? '') as BatchBody;
  const before = server.beforeWrite;
  server.beforeWrite = undefined;
  await before?.();
  if (baseRevision !== server.revision) return refuse('CONFLICT');
  server.revision++;
  server.manifest = { manifest, signature };
  for (const op of ops) {
    if (op.op === 'delete') server.rows.delete(op.id);
    else server.rows.set(op.id, { ...op, vaultRevision: server.revision });
  }
  if (server.dropAnswer) {
    server.dropAnswer = false;
    throw new TypeError('network');
  }
  return answer({ vaultRevision: server.revision });
});

async function newDevice() {
  // Each device gets its own copy of the modules, and its own memory of revisions.
  const known = new Map<string, string>();
  vi.resetModules();
  vi.doMock('../src/lib/local-store.ts', () => ({
    recall: (key: string) => Promise.resolve(known.get(key)),
    remember: (key: string, value: string) => Promise.resolve(known.set(key, value)),
  }));
  const { KeyRing, ready } = await import('@mcv/crypto');
  await ready();
  const store = await import('../src/features/vault/store.ts');
  const ring = new KeyRing();
  const unlock = async () => {
    await ring.unlock(USER, EXPORT_KEY.slice(), keys);
    await store.open(ring, USER);
  };
  const lock = (keepDraft = true) => {
    store.close(keepDraft);
    ring.wipe();
  };
  const titles = () => store.useVault.getState().items.map(({ item }) => item.title);
  await unlock();
  return { ...store, unlock, lock, titles, state: store.useVault.getState };
}

beforeEach(async () => {
  const { KeyRing, ready } = await import('@mcv/crypto');
  await ready();
  const ring = new KeyRing();
  keys = (await ring.create(USER, EXPORT_KEY.slice())).keys;
  server = { revision: 0, rows: new Map(), manifest: null, sent: [], reports: [] };
});

const login = (title: string, change: Partial<ItemOf<'login'>> = {}): Item => ({
  schema: 1,
  type: 'login',
  title,
  username: 'me@example.com',
  password: 'hunter2hunter2',
  urls: ['https://example.com'],
  tags: ['work'],
  favorite: false,
  archived: false,
  customFields: [],
  attachments: [],
  createdAt: 1,
  updatedAt: 1,
  ...change,
});

describe('saving', () => {
  it('shows the same vault after a lock and on another device, and sends only ciphertext', async () => {
    const a = await newDevice();
    expect(a.state()).toMatchObject({ ready: true, items: [], tamper: null });
    await a.saveItem(uuidv7(), 0, login('Bank'));
    await a.saveItem(uuidv7(), 0, login('Airline'));
    expect(a.titles()).toEqual(['Airline', 'Bank']);

    const items = a.state().items;
    a.lock();
    expect(a.state()).toMatchObject({ ready: false, items: [] });
    await a.unlock();
    expect(a.state().items).toEqual(items);
    expect((await newDevice()).state().items).toEqual(items);
    expect(server.sent.join()).not.toMatch(/Bank|hunter2|example|work/);
  });

  it('keeps fields that a newer version of the app added', async () => {
    const a = await newDevice();
    const id = uuidv7();
    await a.saveItem(id, 0, { ...login('Bank'), colour: 'red' });
    a.lock();
    await a.unlock();
    await a.changeItem(id, { favorite: true });
    expect(a.state().items[0]?.item).toMatchObject({ favorite: true, colour: 'red' });
  });

  it('merges with changes to other items on its own', async () => {
    const [a, b] = [await newDevice(), await newDevice()];
    await a.saveItem(uuidv7(), 0, login('From A'));
    await b.saveItem(uuidv7(), 0, login('From B'));
    expect(b.titles()).toEqual(['From A', 'From B']);
    await a.sync();
    expect(a.titles()).toEqual(['From A', 'From B']);
    expect([a.state().tamper, b.state().tamper]).toEqual([null, null]);
  });

  it('asks the owner when both devices edited the same item', async () => {
    const [a, b] = [await newDevice(), await newDevice()];
    const id = uuidv7();
    await a.saveItem(id, 0, login('Bank'));
    await b.sync();
    await a.saveItem(id, 1, login('Bank A'));
    const conflict: unknown = await b.saveItem(id, 1, login('Bank B')).catch((e: unknown) => e);
    expect(conflict).toBeInstanceOf(b.EditConflict);
    expect((conflict as InstanceType<typeof b.EditConflict>).latest).toMatchObject({
      revision: 2,
      item: { title: 'Bank A' },
    });
    await b.saveItem(id, 2, login('Bank merged'));
    await a.sync();
    expect(a.titles()).toEqual(['Bank merged']);

    await a.deleteForever([id]);
    await expect(b.saveItem(id, 3, login('Bank B'))).rejects.toMatchObject({ latest: null });
    expect(b.titles()).toEqual([]);
    expect(b.state().tamper).toBeNull();
  });

  it('can be repeated when the answer was lost', async () => {
    const a = await newDevice();
    const id = uuidv7();
    server.dropAnswer = true;
    await expect(a.saveItem(id, 0, login('Bank'))).rejects.toMatchObject({ code: 'OFFLINE' });
    await a.saveItem(id, 0, login('Bank', { updatedAt: 5 }));
    expect(a.titles()).toEqual(['Bank']);
    expect(server.revision).toBe(1);
  });

  it('keeps folders from both devices', async () => {
    const [a, b] = [await newDevice(), await newDevice()];
    const add = (name: string) => (folders: { id: string; name: string; color: string }[]) => [
      ...folders,
      { id: name, name, color: 'sky' },
    ];
    await a.changeFolders(add('Work'));
    await b.changeFolders(add('Home'));
    expect(b.state().folders.map(({ name }) => name)).toEqual(['Home', 'Work']);
    expect(server.rows.size).toBe(1);
  });

  it('refuses an item that is too large', async () => {
    const a = await newDevice();
    const item = login('Bank', { notes: 'न'.repeat(20_000), password: 'x'.repeat(10_000) });
    await expect(a.saveItem(uuidv7(), 0, item)).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(server.revision).toBe(0);
  });

  it('stores nothing in memory when the vault locks during a save', async () => {
    const a = await newDevice();
    server.beforeWrite = () => a.lock();
    await expect(a.saveItem(uuidv7(), 0, login('Bank'))).rejects.toMatchObject({ code: 'LOCKED' });
    expect(a.state().items).toEqual([]);
    await a.unlock();
    expect(a.titles()).toEqual(['Bank']);
  });
});

describe('trash', () => {
  it('restores items, and deletes them for good after 30 days', async () => {
    const a = await newDevice();
    const [kept, old] = [uuidv7(), uuidv7()];
    await a.saveItem(kept, 0, login('Kept'));
    await a.saveItem(old, 0, login('Old', { trashedAt: Date.now() - 31 * DAY }));
    await a.moveToTrash(kept);
    expect(server.rows.get(kept)?.trashed).toBe(true);
    await a.restoreItem(kept);
    expect(server.rows.get(kept)?.trashed).toBe(false);
    await a.moveToTrash(kept);
    a.lock();
    await a.unlock();
    expect(a.titles()).toEqual(['Kept']);
    expect([...server.rows.keys()]).toEqual([kept]);
  });
});

describe('a dishonest server', () => {
  const lies: Record<string, (result: SyncResult) => SyncResult> = {
    item_missing: (r) => ({ ...r, items: r.items.slice(1) }),
    item_unexpected: (r) => ({
      ...r,
      items: [...r.items, { ...(r.items[0] as SyncedItem), id: uuidv7() }],
    }),
    item_changed: (r) => ({
      ...r,
      items: r.items.map((item, i) => ({
        ...item,
        envelope: (r.items[1 - i] as SyncedItem).envelope,
      })),
    }),
    bad_signature: (r) => ({
      ...r,
      manifest: { manifest: r.manifest?.manifest ?? '', signature: 'A'.repeat(86) },
    }),
    rollback: () => ({ vaultRevision: 0, items: [], manifest: null, next: null }),
  };

  it.each(Object.entries(lies))('is caught: %s', async (reason, lie) => {
    const a = await newDevice();
    await a.saveItem(uuidv7(), 0, login('One'));
    await a.saveItem(uuidv7(), 0, login('Two'));
    a.lock();
    server.lie = lie;
    await a.unlock();
    expect(a.state().tamper).toBe(reason);
    expect(server.reports).toMatchObject([{ reason, expected: 2 }]);
    await expect(a.saveItem(uuidv7(), 0, login('Three'))).rejects.toThrow('Editing is off');
    expect(server.revision).toBe(2);
  });

  it('cannot bring back an older vault, even a correctly signed one', async () => {
    const [a, b] = [await newDevice(), await newDevice()];
    const id = uuidv7();
    await a.saveItem(id, 0, login('Old password'));
    const old = { ...server, rows: new Map(server.rows) };
    await b.sync();
    await a.saveItem(id, 1, login('New password'));
    server = old;
    await a.sync();
    expect(a.state().tamper).toBe('rollback');
    expect(a.titles()).toEqual(['New password']);
    a.lock();
    await a.unlock(); // remembered on this device
    expect(a.state().tamper).toBe('rollback');
    expect(a.titles()).toEqual(['Old password']);
  });
});

it('shows a failed download and recovers', async () => {
  const a = await newDevice();
  await a.saveItem(uuidv7(), 0, login('Bank'));
  server.lie = () => {
    throw new TypeError('network');
  };
  await a.sync();
  expect(a.state()).toMatchObject({ syncError: expect.stringContaining('offline') as string });
  expect(a.titles()).toEqual(['Bank']);
  server.lie = undefined;
  await a.sync();
  expect(a.state().syncError).toBe('');
});

it('an unsaved form survives a lock, but not a sign-out', async () => {
  const a = await newDevice();
  const form = { path: '/new', id: uuidv7(), base: 0, values: { password: 'generated' } };
  a.watchForm(() => form);
  a.lock();
  expect(a.peekDraft('/new')).toBeNull();
  await a.unlock();
  expect(a.peekDraft('/other')).toBeNull();
  expect(a.peekDraft('/new')).toEqual(form);
  a.dropDraft();
  expect(a.peekDraft('/new')).toBeNull();
  a.lock(false);
  await a.unlock();
  expect(a.peekDraft('/new')).toBeNull();
});
