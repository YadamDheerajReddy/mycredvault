import { uuidv7 } from '@mcv/shared';
import {
  CHUNKS_PER_PART,
  MAX_STORED_CHARS,
  PART_CHARS,
  type StoredFile,
} from '@mcv/shared/files-api';
import { beforeEach, expect, it, vi } from 'vitest';
import { runJobs } from '../src/jobs.ts';
import { sha256 } from '../src/lib/tokens.ts';
import type { Authenticator } from './authenticator.ts';
import { Browser, createOwner, rows, stepUp, testEnv, wipeDatabase } from './helpers.ts';

let browser: Browser;
let key: Authenticator;
let item: string;

const sealed = (chars: number) =>
  `{"v":1,"alg":"xc20p","n":"${'n'.repeat(32)}","ct":"${'c'.repeat(chars)}"}`;

beforeEach(async () => {
  vi.useRealTimers();
  await wipeDatabase();
  ({ browser, key } = await createOwner());
  item = uuidv7();
  const envelope = sealed(704);
  const op = { op: 'put', id: item, revision: 1, wrappedKey: sealed(64), envelope, trashed: false };
  await batch(0, { ...op, envelopeHash: await sha256(envelope) });
});

const batch = (baseRevision: number, op: object) =>
  browser.call('/api/vault/batch', {
    baseRevision,
    ops: [op],
    manifest: `{"items":[],"revision":${baseRevision + 1}}`,
    signature: 's'.repeat(86),
  });
const fileOf = (change: object = {}) => ({
  id: uuidv7(),
  itemId: item,
  wrappedKey: sealed(64),
  header: 'h'.repeat(32),
  metaEnvelope: sealed(704),
  chunkCount: CHUNKS_PER_PART + 1,
  ...change,
});
const full = 'a'.repeat(PART_CHARS);
const list = async () =>
  (await browser.call<{ files: StoredFile[] }>(`/api/files?item=${item}`)).files;
async function upload() {
  const file = fileOf();
  await browser.call('/api/files', file);
  await browser.call(`/api/files/${file.id}/parts/0`, full, 'PUT');
  await browser.call(`/api/files/${file.id}/parts/1`, 'b'.repeat(90), 'PUT');
  await browser.call(`/api/files/${file.id}/complete`, {});
  return file;
}

it('stores a file in parts and gives it back unchanged', async () => {
  const file = await upload();
  expect(await list()).toEqual([{ ...file, itemId: undefined }]);
  const part = async (n: number) =>
    (await browser.request(`/api/files/${file.id}/parts/${n}`)).text();
  expect(await part(0)).toBe(full);
  expect(await part(1)).toBe('b'.repeat(90));
  expect(await browser.fail(`/api/files/${file.id}/parts/2`)).toBe('404 NOT_FOUND');
  expect(await rows('SELECT stored_bytes AS n FROM files')).toEqual([{ n: PART_CHARS + 90 }]);
});

it('shows a file only when all parts are there', async () => {
  const file = fileOf();
  await browser.call('/api/files', file);
  const part = (n: number | string) => `/api/files/${file.id}/parts/${n}`;
  await browser.call(part(1), 'b'.repeat(90), 'PUT');
  expect(await browser.fail(`/api/files/${file.id}/complete`, {})).toBe('400 VALIDATION');
  expect(await list()).toEqual([]);
  expect(await browser.fail(part(1))).toBe('404 NOT_FOUND');
  // Wrong size, not base64url, beyond the end, too large.
  expect(await browser.fail(part(0), 'a'.repeat(90), 'PUT')).toBe('400 VALIDATION');
  expect(await browser.fail(part(1), '<b>', 'PUT')).toBe('400 VALIDATION');
  expect(await browser.fail(part(2), 'b', 'PUT')).toBe('400 VALIDATION');
  expect(await browser.fail(part('x'), 'b', 'PUT')).toBe('400 VALIDATION');
  expect(await browser.fail(part(0), `${full}a`, 'PUT')).toBe('400 VALIDATION');
  // A part may be sent again.
  await browser.call(part(1), 'c'.repeat(80), 'PUT');
  await browser.call(part(0), full, 'PUT');
  await browser.call(`/api/files/${file.id}/complete`, {});
  expect(await browser.fail(part(1), 'late', 'PUT')).toBe('404 NOT_FOUND');
});

it('refuses unknown items, reused ids, too many chunks and a full vault', async () => {
  const file = await upload();
  expect(await browser.fail('/api/files', fileOf({ itemId: uuidv7() }))).toBe('400 VALIDATION');
  expect(await browser.fail('/api/files', fileOf({ id: file.id }))).toBe('400 VALIDATION');
  expect(await browser.fail('/api/files', fileOf({ chunkCount: 401 }))).toBe('400 VALIDATION');
  await testEnv.DB.prepare('UPDATE files SET stored_bytes = ?').bind(MAX_STORED_CHARS).run();
  expect(await browser.fail('/api/files', fileOf())).toBe('413 VALIDATION');
  expect(await new Browser().fail(`/api/files?item=${item}`)).toBe('401 UNAUTHORIZED');
});

it('deletes a file with step-up, and all files with their item', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const file = await upload();
  await upload();
  vi.setSystemTime(Date.now() + 6 * 60_000);
  expect(await browser.fail(`/api/files/${file.id}`, undefined, 'DELETE')).toBe(
    '403 STEPUP_REQUIRED',
  );
  const started = fileOf();
  await browser.call('/api/files', started);
  await browser.call(`/api/files/${started.id}`, undefined, 'DELETE');
  await stepUp(browser, key);
  await browser.call(`/api/files/${file.id}`, undefined, 'DELETE');
  expect(await list()).toHaveLength(1);

  await batch(1, { op: 'delete', id: item });
  expect(await rows('SELECT id FROM files')).toEqual([]);
  expect(await rows('SELECT part FROM file_parts')).toEqual([]);
});

it('the clean-up removes uploads that were given up', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const done = await upload();
  await browser.call('/api/files', fileOf());
  vi.setSystemTime(Date.now() + 25 * 60 * 60_000);
  await runJobs(testEnv.DB);
  expect(await rows('SELECT id FROM files')).toEqual([{ id: done.id }]);
});
