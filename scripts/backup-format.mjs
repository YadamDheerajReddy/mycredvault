/** Reading a database backup and checking that it is whole. No network, no files. */
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

/** D1 refuses statements over 100 KB, and a part of an attachment is five times that. */
export const MAX_STATEMENT_BYTES = 90_000;
/** Even if every character needed 4 bytes or had to be escaped, this stays below the limit. */
const PIECE = 20_000;

const sha256 = (text) => createHash('sha256').update(text).digest('base64url');
const name = (text) => `"${text.replaceAll('"', '""')}"`;
const literal = (value) => {
  if (value === null) return 'NULL';
  if (value instanceof Uint8Array) return `X'${Buffer.from(value).toString('hex')}'`;
  return typeof value === 'string' ? `'${value.replaceAll("'", "''")}'` : String(value);
};

/** Opens the SQL text of `d1 export` in memory. Throws if the file is damaged. */
export function load(dump) {
  const db = new DatabaseSync(':memory:', { enableForeignKeyConstraints: false });
  db.exec(dump);
  return db;
}

const tablesOf = (db) =>
  db
    .prepare(
      `SELECT name, sql FROM sqlite_master
       WHERE type = 'table' AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' ORDER BY rowid`,
    )
    .all();

/** Row counts, and what is wrong. An empty list of problems means the backup is complete. */
export function inspect(db) {
  const problems = [];
  const all = (sql) => db.prepare(sql).all();
  const tables = tablesOf(db).map((table) => table.name);
  for (const needed of ['users', 'vault_items', 'vault_manifests', 'files', 'file_parts']) {
    if (!tables.includes(needed)) return { counts: {}, problems: [`No table ${needed}`] };
  }
  const counts = Object.fromEntries(
    tables.map((table) => [table, all(`SELECT COUNT(*) AS n FROM ${name(table)}`)[0].n]),
  );
  if (all('PRAGMA integrity_check')[0].integrity_check !== 'ok') problems.push('Damaged database');
  if (all('PRAGMA foreign_key_check').length > 0) problems.push('Rows that belong to nothing');

  const users = all("SELECT id, vault_revision FROM users WHERE status = 'active'");
  if (users.length !== 1) problems.push(`${users.length} accounts instead of 1`);
  for (const { id, vault_revision: revision } of users) {
    const { latest } = db
      .prepare('SELECT MAX(vault_revision) AS latest FROM vault_manifests WHERE user_id = ?')
      .get(id);
    if (revision > 0 && latest !== revision) problems.push('The newest signed manifest is missing');
  }
  for (const { id, envelope, envelope_hash: hash } of all(
    'SELECT id, envelope, envelope_hash FROM vault_items',
  )) {
    if (sha256(envelope) !== hash) problems.push(`Item ${id} is damaged`);
  }
  for (const { id } of all(
    `SELECT id FROM files WHERE status = 'complete' AND stored_bytes <>
       (SELECT COALESCE(SUM(LENGTH(data)), 0) FROM file_parts WHERE file_id = files.id)`,
  )) {
    problems.push(`File ${id} is incomplete`);
  }
  return { counts, problems };
}

/** The whole database as statements that D1 accepts. */
export function* statements(db) {
  yield 'PRAGMA defer_foreign_keys = TRUE';
  const tables = tablesOf(db);
  for (const { sql } of tables) yield sql;
  for (const table of tables) {
    const columns = db.prepare(`PRAGMA table_info(${name(table.name)})`).all();
    const keys = columns.filter(({ pk }) => pk > 0).map((column) => column.name);
    for (const row of db.prepare(`SELECT * FROM ${name(table.name)}`).iterate()) {
      yield* insert(table.name, row, keys);
    }
  }
  const rest = "SELECT sql FROM sqlite_master WHERE type <> 'table' AND sql IS NOT NULL";
  for (const { sql } of db.prepare(rest).all()) yield sql;
}

/** One INSERT. Texts that do not fit are cut, and the pieces added one by one. */
function* insert(table, row, keys) {
  const first = { ...row };
  const later = [];
  const build = () =>
    `INSERT INTO ${name(table)} (${Object.keys(first).map(name).join(', ')}) ` +
    `VALUES (${Object.values(first).map(literal).join(', ')})`;
  const longest = () =>
    Object.keys(first)
      .filter((column) => typeof first[column] === 'string' && first[column].length > PIECE)
      .sort((a, b) => first[b].length - first[a].length)[0];

  while (Buffer.byteLength(build()) > MAX_STATEMENT_BYTES) {
    const column = longest();
    if (!column || keys.length === 0) throw new Error(`A row of ${table} is too large for D1`);
    const pieces = cut(first[column]);
    first[column] = pieces.shift();
    later.push(...pieces.map((piece) => [column, piece]));
  }
  yield build();
  const where = keys.map((key) => `${name(key)} = ${literal(row[key])}`).join(' AND ');
  for (const [column, piece] of later) {
    yield `UPDATE ${name(table)} SET ${name(column)} = ${name(column)} || ${literal(piece)} WHERE ${where}`;
  }
}

/** Never between the two halves of one character, such as an emoji. */
function cut(text) {
  const pieces = [];
  for (let at = 0; at < text.length;) {
    let end = Math.min(at + PIECE, text.length);
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end -= 1;
    pieces.push(text.slice(at, end));
    at = end;
  }
  return pieces;
}
