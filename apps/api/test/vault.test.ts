import { uuidv7 } from '@mcv/shared';
import type { SyncResult, VaultOp } from '@mcv/shared/vault-api';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Authenticator } from './authenticator.ts';
import { sha256 } from '../src/lib/tokens.ts';
import { Browser, createOwner, rows, signIn, stepUp, testEnv, wipeDatabase } from './helpers.ts';

let browser: Browser;
let key: Authenticator;

beforeEach(async () => {
  await wipeDatabase();
  ({ browser, key } = await createOwner());
});

const DAY = 24 * 60 * 60_000;
const signature = 's'.repeat(86);
const sealed = (chars: number, fill = 'c') =>
  `{"v":1,"alg":"xc20p","n":"${'n'.repeat(32)}","ct":"${fill.repeat(chars)}"}`;
/** 512 bytes of padded payload and a 16-byte tag are 704 base64url characters. */
const SIZE = 704;

async function put(
  id: string,
  revision = 1,
  change: Partial<Extract<VaultOp, { op: 'put' }>> = {},
): Promise<VaultOp> {
  const envelope = change.envelope ?? sealed(SIZE, String(revision % 10));
  const envelopeHash = await sha256(envelope);
  const wrappedKey = sealed(64);
  return { op: 'put', id, revision, wrappedKey, envelope, envelopeHash, trashed: false, ...change };
}
const batch = (baseRevision: number, ...ops: VaultOp[]) => ({
  baseRevision,
  ops,
  manifest: `{"items":[],"revision":${baseRevision + 1}}`,
  signature,
});
const settle = (ops: (VaultOp | Promise<VaultOp>)[]) =>
  Promise.all(ops.map((op) => Promise.resolve(op)));
const save = async (baseRevision: number, ...ops: (VaultOp | Promise<VaultOp>)[]) =>
  browser.call<{ vaultRevision: number }>(
    '/api/vault/batch',
    batch(baseRevision, ...(await settle(ops))),
  );
const refused = async (baseRevision: number, ...ops: (VaultOp | Promise<VaultOp>)[]) =>
  browser.fail('/api/vault/batch', batch(baseRevision, ...(await settle(ops))));
const sync = (since = 0, after = '') =>
  browser.call<SyncResult>(`/api/vault/sync?since=${since}${after && `&after=${after}`}`);

describe('sync', () => {
  it('starts empty', async () => {
    expect(await sync()).toEqual({ vaultRevision: 0, items: [], manifest: null, next: null });
  });

  it('returns only what changed, with the manifest', async () => {
    const [a, b] = [uuidv7(), uuidv7()];
    expect(await save(0, put(a))).toEqual({ vaultRevision: 1 });
    await save(1, put(b));
    const all = await sync();
    expect(all.items.map((item) => item.id)).toEqual([a, b]);
    expect(all.items[0]).toEqual({
      id: a,
      revision: 1,
      wrappedKey: sealed(64),
      envelope: sealed(SIZE, '1'),
    });
    const { items, manifest, vaultRevision } = await sync(1);
    expect(items.map((item) => item.id)).toEqual([b]);
    expect(manifest).toEqual({ manifest: '{"items":[],"revision":2}', signature });
    expect(vaultRevision).toBe(2);
    expect(await sync(2)).toEqual({ vaultRevision: 2, items: [], manifest: null, next: null });
  });

  it('splits a large vault into pages and sends the manifest with the last', async () => {
    const ids = Array.from({ length: 250 }, () => uuidv7()).sort();
    for (let i = 0; i < 3; i++) {
      await save(i, ...ids.slice(i * 100, i * 100 + 100).map((id) => put(id)));
    }
    const first = await sync();
    expect(first.items).toHaveLength(200);
    expect(first.manifest).toBeNull();
    const second = await sync(first.next?.since, first.next?.after);
    expect(second.next).toBeNull();
    expect(second.manifest).not.toBeNull();
    expect([...first.items, ...second.items].map((item) => item.id)).toEqual(ids);
  });

  it('sends the manifest after the last page even if that page is empty', async () => {
    const ids = Array.from({ length: 100 }, () => uuidv7()).sort();
    await save(0, ...ids.map((id) => put(id)));
    await save(1, ...ids.map((id) => put(id, 2)));
    const { manifest, items } = await sync(2, ids.at(-1));
    expect(items).toEqual([]);
    expect(manifest).not.toBeNull();
  });

  it.each(['', '?since=-1', '?since=x', '?since=1&after=x', '?since=1&more=1'])(
    'rejects %j',
    async (query) => {
      expect(await browser.fail(`/api/vault/sync${query}`)).toBe('400 VALIDATION');
    },
  );
});

describe('batch', () => {
  it('keeps the old version when an item changes', async () => {
    const id = uuidv7();
    await save(0, put(id));
    await save(1, put(id, 2));
    const { items } = await sync();
    expect(items).toMatchObject([{ id, revision: 2, envelope: sealed(SIZE, '2') }]);
    const { versions } = await browser.call<{ versions: object[] }>(
      `/api/vault/items/${id}/history`,
    );
    expect(versions).toMatchObject([{ revision: 1, envelope: sealed(SIZE, '1') }]);
  });

  it('keeps the last 10 versions and 21 manifests', async () => {
    const id = uuidv7();
    for (let i = 0; i < 23; i++) await save(i, put(id, i + 1));
    const history = await rows<{ revision: number }>(
      'SELECT revision FROM vault_item_history ORDER BY revision',
    );
    expect(history.map((row) => row.revision)).toEqual([13, 14, 15, 16, 17, 18, 19, 20, 21, 22]);
    expect(await rows('SELECT min(vault_revision) AS low, count(*) AS n FROM vault_manifests')) //
      .toEqual([{ low: 3, n: 21 }]);
  });

  it('refuses changes made against an old vault or item, and stores nothing', async () => {
    const [a, b] = [uuidv7(), uuidv7()];
    await save(0, put(a));
    expect(await refused(0, put(b))).toBe('409 CONFLICT');
    expect(await refused(5, put(b))).toBe('409 CONFLICT');
    expect(await refused(1, put(b), put(a))).toBe('409 CONFLICT');
    expect(await refused(1, put(b), put(a, 3))).toBe('409 CONFLICT');
    expect(await refused(1, put(b, 2))).toBe('409 CONFLICT');
    expect(await refused(1, put(b), { op: 'delete', id: uuidv7() })).toBe('409 CONFLICT');
    expect(await sync()).toMatchObject({ vaultRevision: 1, items: [{ id: a, revision: 1 }] });
  });

  it('lets one of several simultaneous writers win', async () => {
    const id = uuidv7();
    await save(0, put(id));
    const tries = await Promise.all(
      Array.from({ length: 5 }, async () =>
        browser.request('/api/vault/batch', batch(1, await put(id, 2))),
      ),
    );
    expect(tries.map((res) => res.status).sort()).toEqual([200, 409, 409, 409, 409]);
    expect(await sync()).toMatchObject({ vaultRevision: 2, items: [{ revision: 2 }] });
    expect(await rows('SELECT revision FROM vault_item_history')).toEqual([{ revision: 1 }]);
  });

  it('checks the hash, the size and the manifest revision', async () => {
    const id = uuidv7();
    expect(await refused(0, put(id, 1, { envelopeHash: 'x'.repeat(43) }))).toBe('400 VALIDATION');
    expect(await refused(0, put(id, 1, { envelope: sealed(SIZE + 2) }))).toBe('400 VALIDATION');
    expect(await refused(0, put(id, 1, { envelope: sealed(21) }))).toBe('400 VALIDATION');
    expect(await refused(0, put(id, 1, { envelope: '{"title":"plain"}' }))).toBe('400 VALIDATION');
    const big = Math.ceil(((64 * 1024 + 16) * 4) / 3);
    expect(await refused(0, put(id, 1, { envelope: sealed(big) }))).toBe('400 VALIDATION');
    const manifest = '{"items":[],"revision":7}';
    expect(await browser.fail('/api/vault/batch', { ...batch(0, await put(id)), manifest })).toBe(
      '400 VALIDATION',
    );
    expect(await refused(0)).toBe('400 VALIDATION');
    expect(await refused(0, put(id), put(id))).toBe('400 VALIDATION');
    expect(await rows('SELECT id FROM vault_items')).toEqual([]);
  });

  it('accepts bodies over 64 KB here, but not over 1 MB', async () => {
    const envelope = sealed(Math.ceil(((63 * 1024 + 16) * 4) / 3));
    expect(envelope.length).toBeGreaterThan(64 * 1024);
    await save(0, put(uuidv7(), 1, { envelope }));
    expect(
      await browser.fail('/api/vault/batch', { ...batch(1), manifest: 'x'.repeat(1024 * 1024) }),
    ).toBe('400 VALIDATION');
  });
});

describe('trash', () => {
  const age = (days: number) =>
    testEnv.DB.prepare('UPDATE vault_items SET deleted_at = ?')
      .bind(Date.now() - days * DAY)
      .run();
  const deletedAt = async () =>
    (await rows<{ deleted_at: number | null }>('SELECT deleted_at FROM vault_items'))[0]
      ?.deleted_at;

  it('remembers when an item was trashed, until it is restored', async () => {
    const id = uuidv7();
    await save(0, put(id));
    expect(await deletedAt()).toBeNull();
    await save(1, put(id, 2, { trashed: true }));
    await age(5);
    const first = await deletedAt();
    await save(2, put(id, 3, { trashed: true }));
    expect(await deletedAt()).toBe(first);
    await save(3, put(id, 4));
    expect(await deletedAt()).toBeNull();
  });

  it('needs a fresh passkey check to delete for good', async () => {
    const id = uuidv7();
    await save(0, put(id));
    await save(1, put(id, 2, { trashed: true }));
    await testEnv.DB.prepare('UPDATE sessions SET stepup_until = 0').run();
    expect(await refused(2, { op: 'delete', id })).toBe('403 STEPUP_REQUIRED');
    await stepUp(browser, key);
    await save(2, { op: 'delete', id });
    expect(await rows('SELECT id FROM vault_items')).toEqual([]);
    expect(await rows('SELECT id FROM vault_item_history')).toEqual([]);
  });

  it('needs no passkey once 30 days have passed', async () => {
    const id = uuidv7();
    await save(0, put(id, 1, { trashed: true }));
    await testEnv.DB.prepare('UPDATE sessions SET stepup_until = 0').run();
    await age(29);
    expect(await refused(1, { op: 'delete', id })).toBe('403 STEPUP_REQUIRED');
    await age(30.1);
    expect(await save(1, { op: 'delete', id })).toEqual({ vaultRevision: 2 });
  });
});

describe('the stored record', () => {
  it('is the whole row, and belongs to its owner', async () => {
    const id = uuidv7();
    await save(0, put(id));
    const { record } = await browser.call<{ record: object }>(`/api/vault/items/${id}`);
    expect([record]).toEqual(await rows('SELECT * FROM vault_items'));
    expect(record).toMatchObject({ id, envelope: sealed(SIZE, '1'), envelope_size: 528 });

    expect(await browser.fail(`/api/vault/items/${uuidv7()}`)).toBe('404 NOT_FOUND');
    expect(await browser.fail('/api/vault/items/x')).toBe('400 VALIDATION');
  });
});

describe('access', () => {
  it('needs a session on every route', async () => {
    const stranger = new Browser();
    const id = uuidv7();
    expect(await stranger.fail('/api/vault/sync?since=0')).toBe('401 UNAUTHORIZED');
    expect(await stranger.fail(`/api/vault/items/${id}/history`)).toBe('401 UNAUTHORIZED');
    expect(await stranger.fail(`/api/vault/items/${id}`)).toBe('401 UNAUTHORIZED');
    expect(await stranger.fail('/api/vault/batch', batch(0, await put(id)))) //
      .toBe('401 UNAUTHORIZED');
    expect(await stranger.fail('/api/vault/tamper', {})).toBe('401 UNAUTHORIZED');
    expect(await stranger.fail('/api/auth/passkeys')).toBe('401 UNAUTHORIZED');
  });

  it('shares the vault between two browsers', async () => {
    const other = new Browser();
    await signIn(other, key, 'e'.repeat(43));
    const id = uuidv7();
    await save(0, put(id));
    expect(await other.call<SyncResult>('/api/vault/sync?since=0')).toMatchObject({
      items: [{ id }],
    });
    expect(await other.fail('/api/vault/batch', batch(0, await put(uuidv7())))) //
      .toBe('409 CONFLICT');
  });

  it('allows 300 requests a minute', async () => {
    await sync();
    await testEnv.DB.prepare("UPDATE rate_limits SET count = 600 WHERE scope = 'vault'").run();
    expect(await browser.fail('/api/vault/sync?since=0')).toBe('429 RATE_LIMITED');
  });

  it('logs a failed integrity check', async () => {
    const report = { reason: 'rollback', expected: 9, actual: 4 };
    await browser.call('/api/vault/tamper', report);
    const [event] = await rows<{ severity: string; detail: string }>(
      "SELECT severity, detail FROM audit_events WHERE type = 'vault.tamper_detected'",
    );
    expect(event).toEqual({ severity: 'critical', detail: JSON.stringify(report) });
    expect(await browser.fail('/api/vault/tamper', { ...report, note: 'x' })) //
      .toBe('400 VALIDATION');
  });
});
