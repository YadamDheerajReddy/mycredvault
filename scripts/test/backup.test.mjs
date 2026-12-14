import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { inspect, load, MAX_STATEMENT_BYTES, statements } from '../backup-format.mjs';

const MIGRATIONS = 'apps/api/migrations';
const schema = readdirSync(MIGRATIONS)
  .filter((file) => file.endsWith('.sql'))
  .map((file) => readFileSync(`${MIGRATIONS}/${file}`, 'utf8'))
  .join('\n');

const add = (db, table, row) => {
  const keys = Object.keys(row);
  db.prepare(`INSERT INTO ${table} (${keys}) VALUES (${keys.map(() => '?')})`).run(
    ...Object.values(row),
  );
};
/** Every column that must have a value, plus the ones given. */
const fill = (db, table, given) => {
  const row = {};
  for (const { name, type, notnull, dflt_value } of db.prepare(`PRAGMA table_info(${table})`).all())
    if (notnull && dflt_value === null) row[name] = type === 'INTEGER' ? 1 : 'x';
  add(db, table, { ...row, ...given });
};

const envelope = JSON.stringify({ ct: randomBytes(70_000).toString('base64url') });
const part = randomBytes(384 * 1024).toString('base64url');
const unicode = `it's 'quoted'; -- 🔐\n`.repeat(8_000);
let db;

beforeEach(() => {
  db = load(schema);
  fill(db, 'users', { id: 'u1', status: 'active', vault_revision: 2 });
  fill(db, 'vault_manifests', { id: 'm1', user_id: 'u1', vault_revision: 1 });
  fill(db, 'vault_manifests', { id: 'm2', user_id: 'u1', vault_revision: 2, manifest: unicode });
  const envelope_hash = createHash('sha256').update(envelope).digest('base64url');
  fill(db, 'vault_items', { id: 'i1', user_id: 'u1', envelope, envelope_hash });
  const file = { id: 'f1', user_id: 'u1', item_id: 'i1', status: 'complete' };
  fill(db, 'files', { ...file, stored_bytes: part.length });
  fill(db, 'file_parts', { file_id: 'f1', part: 0, data: part });
});

describe('restoring a backup', () => {
  it('gives the same database, in statements D1 accepts', () => {
    const list = [...statements(db)];
    expect(list.length).toBeGreaterThan(30);
    for (const sql of list) expect(Buffer.byteLength(sql)).toBeLessThanOrEqual(MAX_STATEMENT_BYTES);

    const copy = load(list.map((sql) => `${sql};`).join('\n'));
    expect(inspect(copy)).toEqual(inspect(db));
    expect(inspect(copy).problems).toEqual([]);
    for (const table of ['users', 'vault_items', 'vault_manifests', 'files', 'file_parts']) {
      const all = (from) => JSON.stringify(from.prepare(`SELECT * FROM ${table}`).all());
      expect(all(copy) === all(db), table).toBe(true);
    }
    const objects = 'SELECT name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY name';
    expect(copy.prepare(objects).all()).toEqual(db.prepare(objects).all());
  });

  it.each([
    ['a changed item', "UPDATE vault_items SET envelope = 'other'", 'Item i1 is damaged'],
    ['a missing part', 'DELETE FROM file_parts', 'File f1 is incomplete'],
    ['an old manifest', "DELETE FROM vault_manifests WHERE id = 'm2'", /newest signed manifest/],
    ['no account', 'DELETE FROM users', /0 accounts/],
    ['a missing table', 'DROP TABLE file_parts', 'No table file_parts'],
  ])('notices %s', (_, sql, problem) => {
    db.exec(`PRAGMA foreign_keys = OFF; ${sql}`);
    expect(inspect(db).problems).toContainEqual(
      typeof problem === 'string' ? problem : expect.stringMatching(problem),
    );
  });

  it('refuses a file that is cut off', () => {
    const text = [...statements(db)].map((sql) => `${sql};`).join('\n');
    expect(() => load(text.slice(0, text.length / 2))).toThrow();
  });
});
