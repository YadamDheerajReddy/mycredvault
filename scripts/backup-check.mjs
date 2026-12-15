/**
 * Opens a backup and checks that it is whole. With a file name at the end, it also
 * writes the SQL that restores it into an empty database. See docs/BACKUPS.md.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { Decrypter } from 'age-encryption';
import { inspect, load, statements } from './backup-format.mjs';
import { stop } from './wrangler.mjs';

const [file, output] = process.argv.slice(2);
if (!file) stop('Usage: pnpm backup:check <backup.sql.gz.age> [restore.sql]');
if (!existsSync(file)) stop(`There is no file ${file}`);
if (output && existsSync(output)) stop(`${output} exists already. Choose another name.`);
const keyFile = process.env.BACKUP_KEY ?? join(homedir(), 'mycredvault-backup-key.txt');
if (!existsSync(keyFile)) {
  stop(`Put the backup key at ${keyFile}, or set BACKUP_KEY to where it is.`);
}
const identity = /^AGE-SECRET-KEY-\S+$/m.exec(readFileSync(keyFile, 'utf8'))?.[0];
if (!identity) stop(`${keyFile} holds no key.`);

const decrypter = new Decrypter();
decrypter.addIdentity(identity);
const opened = await decrypter.decrypt(readFileSync(file)).catch(() => null);
if (!opened) stop('This key does not open this file, or the file is damaged.');

const db = load(gunzipSync(opened).toString('utf8'));
const { counts, problems } = inspect(db);
for (const [table, count] of Object.entries(counts))
  console.log(`${String(count).padStart(7)}  ${table}`);
if (problems.length > 0) stop(`This backup has problems:\n  ${problems.join('\n  ')}`);
console.log('\nThe backup is complete: every item, the signed list of items, and every file.');

if (output) {
  writeFileSync(output, '', { flag: 'wx', mode: 0o600 });
  for (const sql of statements(db)) writeFileSync(output, `${sql};\n`, { flag: 'a' });
  console.log(`\nWritten: ${output}. Delete it once the new database works.`);
}
