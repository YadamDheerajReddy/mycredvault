import type { WrappedKeys } from '@mcv/crypto';
import { uuidv7 } from '@mcv/shared';
import type { Item, ItemOf } from '@mcv/shared/vault';
import { PART_CHARS, type StoredFile } from '@mcv/shared/files-api';
import type {
  BatchBody,
  ItemVersion,
  SyncedItem,
  SyncResult,
  TamperReport,
} from '@mcv/shared/vault-api';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const USER = uuidv7();
const EXPORT_KEY = new Uint8Array(64).fill(7);
const DAY = 24 * 60 * 60_000;

type Row = SyncedItem & { vaultRevision: number; trashed: boolean };
type FileRow = StoredFile & { parts: string[]; complete: boolean };
/** A server that follows the rules of apps/api/src/routes/vault.ts until told otherwise. */
let server: {
  revision: number;
  rows: Map<string, Row>;
  history: Map<string, ItemVersion[]>;
  files: Map<string, FileRow>;
  /** Breaks this many of the next file transfers. */
  breakParts: number;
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

function handleFiles(path: string[], method: string | undefined, body: string | undefined) {
  const [id = '', what, n] = path;
  if (!id && method === 'POST') {
    const file = JSON.parse(body ?? '') as StoredFile;
    server.files.set(file.id, { ...file, parts: [], complete: false });
    return answer({});
  }
  if (!id) return answer({ files: [...server.files.values()].filter(({ complete }) => complete) });
  const file = server.files.get(id);
  if (!file) return refuse('NOT_FOUND');
  if (what === 'parts') {
    if (server.breakParts-- > 0) return refuse('INTERNAL');
    if (method !== 'PUT') return new Response(file.parts[Number(n)]);
    file.parts[Number(n)] = body ?? '';
  } else if (what === 'complete') file.complete = true;
  else server.files.delete(id);
  return answer({});
}

type Init = { method?: string; body?: string };
vi.stubGlobal('fetch', async (url: string, init?: Init) => {
  const { pathname, searchParams } = new URL(url, 'http://localhost');
  if (init?.body) server.sent.push(init.body);
  if (pathname.startsWith('/api/files')) {
    return handleFiles(pathname.split('/').slice(3), init?.method, init?.body);
  }
  const versions = /^\/api\/vault\/items\/(.+)\/history$/.exec(pathname)?.[1];
  if (versions) return answer({ versions: server.history.get(versions) ?? [] });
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
    else {
      const old = server.rows.get(op.id);
      if (old) {
        server.history.set(op.id, [{ ...old, createdAt: 1 }, ...(server.history.get(op.id) ?? [])]);
      }
      server.rows.set(op.id, { ...op, vaultRevision: server.revision });
    }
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
  const files = await import('../src/features/vault/files.ts');
  const { usePrefs } = await import('../src/lib/prefs.ts');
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
  return { ...store, ...files, usePrefs, unlock, lock, titles, state: store.useVault.getState };
}

beforeEach(async () => {
  const { KeyRing, ready } = await import('@mcv/crypto');
  await ready();
  const ring = new KeyRing();
  keys = (await ring.create(USER, EXPORT_KEY.slice())).keys;
  server = {
    revision: 0,
    rows: new Map(),
    history: new Map(),
    files: new Map(),
    breakParts: 0,
    manifest: null,
    sent: [],
    reports: [],
  };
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

it('restores an earlier version, but keeps the files and lists of today', async () => {
  const a = await newDevice();
  const id = uuidv7();
  await a.saveItem(id, 0, login('Bank', { password: 'first one' }));
  await a.saveItem(id, 1, login('Bank', { password: 'second one', attachments: ['f'] }));
  await a.changeItem(id, { favorite: true });
  const versions = await a.loadHistory(id);
  expect(versions.map(({ revision, item }) => [revision, (item as ItemOf<'login'>).password])) //
    .toEqual([
      [2, 'second one'],
      [1, 'first one'],
    ]);
  await a.restoreVersion(id, (versions[1] as (typeof versions)[0]).item);
  expect(a.state().items).toMatchObject([
    { revision: 4, item: { password: 'first one', attachments: ['f'], favorite: true } },
  ]);
});

it('keeps settings in the vault and forgets them when it locks', async () => {
  const [a, b] = [await newDevice(), await newDevice()];
  expect(a.usePrefs.getState().autoLockMin).toBe(5);
  await a.changePrefs({ autoLockMin: 15 });
  await a.changePrefs({ hiddenLockSec: 0 });
  await b.sync();
  expect(b.usePrefs.getState()).toMatchObject({ autoLockMin: 15, hiddenLockSec: 0 });
  expect(b.state().items).toEqual([]);
  expect(server.rows.size).toBe(1);
  b.lock();
  expect(b.usePrefs.getState().autoLockMin).toBe(5);
});

describe('import', () => {
  it('adds many items in several uploads and puts them in folders', async () => {
    const a = await newDevice();
    await a.changeFolders(() => [{ id: 'work', name: 'Work', color: 'sky' }]);
    const entries = Array.from({ length: 120 }, (_, i) => ({
      item: login(`Login ${i}`),
      folder: i % 2 ? 'WORK' : 'Home',
    }));
    const progress: number[] = [];
    await a.importItems(entries, (done) => progress.push(done));
    expect(progress).toEqual([50, 100, 120]);
    const { items, folders } = a.state();
    expect(items).toHaveLength(120);
    expect(folders.map(({ name }) => name)).toEqual(['Home', 'Work']);
    expect(items.filter(({ item }) => item.folderId === 'work')).toHaveLength(60);
    expect(Math.max(...server.sent.map(({ length }) => length))).toBeLessThan(1024 * 1024);
  });

  it('splits large items over more uploads', async () => {
    const a = await newDevice();
    const entries = Array.from({ length: 12 }, () => ({
      item: login('Big', { notes: 'x'.repeat(40_000) }),
    }));
    await a.importItems(entries, () => undefined);
    expect(a.state().items).toHaveLength(12);
    expect(Math.max(...server.sent.map(({ length }) => length))).toBeLessThan(1024 * 1024);
  });
});

describe('files', () => {
  const content = new Uint8Array(1_200_000).map((_, i) => (i * 7) % 251);
  const picture = () => new File([content], 'passport.jpg', { type: 'image/jpeg' });
  const withItem = async () => {
    const a = await newDevice();
    const id = uuidv7();
    await a.saveItem(id, 0, login('Bank'));
    return { a, id, ids: () => a.state().items[0]?.item.attachments };
  };

  it('come back as they were, and the server sees neither name nor content', async () => {
    const { a, id, ids } = await withItem();
    const progress: number[] = [];
    await a.attach(id, picture(), (fraction) => progress.push(fraction));
    expect(progress.at(-1)).toBe(1);
    const [stored] = [...server.files.values()];
    expect(stored?.parts).toHaveLength(3);
    expect(stored?.parts[0]).toHaveLength(PART_CHARS);
    expect(server.sent.join()).not.toContain('passport');

    const [file] = await a.listFiles(id);
    if (!file) throw new Error('no file');
    expect(ids()).toEqual([file.id]);
    expect(file.meta).toEqual({ name: 'passport.jpg', type: 'image/jpeg', size: content.length });
    const blob = await a.fetchFile(file, () => undefined);
    expect(Buffer.from(await blob.arrayBuffer()).equals(Buffer.from(content))).toBe(true);

    await a.removeFile(id, file.id);
    expect(ids()).toEqual([]);
    expect(server.files.size).toBe(0);
  });

  it('are sent again after a hiccup, and refused when changed', async () => {
    const { a, id } = await withItem();
    server.breakParts = 2;
    await a.attach(id, picture(), () => undefined);
    const [stored] = [...server.files.values()];
    const [file] = await a.listFiles(id);
    if (!file || !stored) throw new Error('no file');
    stored.parts.reverse();
    await expect(a.fetchFile(file, () => undefined)).rejects.toThrow();
    stored.parts = stored.parts.reverse().slice(0, 2);
    await expect(a.fetchFile(file, () => undefined)).rejects.toThrow();
    stored.metaEnvelope = stored.metaEnvelope.replace(/"ct":"../, '"ct":"zz');
    expect(await a.listFiles(id)).toEqual([]);
  });

  it('leave nothing behind when the upload fails', async () => {
    const { a, id, ids } = await withItem();
    const big = { size: 26 * 1024 * 1024 } as File;
    await expect(a.attach(id, big, () => undefined)).rejects.toThrow('25 MB');
    vi.useFakeTimers();
    try {
      server.breakParts = 1000;
      const result = expect(a.attach(id, picture(), () => undefined)).rejects.toThrow('INTERNAL');
      await vi.advanceTimersByTimeAsync(10_000);
      await result;
      await vi.advanceTimersByTimeAsync(10);
    } finally {
      vi.useRealTimers();
    }
    expect(server.files.size).toBe(0);
    expect(ids()).toEqual([]);
  });
});
