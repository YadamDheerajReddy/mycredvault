/**
 * The demo: the real app on this computer, with its own database and invented data. It
 * never touches the live site. See docs/DEMO.md.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { demoVault } from './demo-vault.mjs';
import { localVars } from './local-vars.mjs';
import { stop, wrangler } from './wrangler.mjs';

const ORIGIN = 'http://localhost:8787';
const STATE = '.wrangler/demo';
const SECRETS = '.wrangler/demo-vars.json';
const ROW = '.wrangler/demo-row.json';
const IMPORT = '.wrangler/demo-vault.json';
const [command, ...words] = process.argv.slice(2);

const d1 = (...args) => {
  const local = ['--local', '--persist-to', STATE];
  const result = wrangler(['d1', ...args, ...local]);
  if (result.status !== 0) stop(`The database said no:\n${result.stderr || result.stdout}`);
  return result.stdout;
};
const query = (sql) => JSON.parse(d1('execute', 'mcv-db', '--json', '--command', sql))[0].results;
const quote = (value) =>
  value === null ? 'NULL' : typeof value === 'number' ? value : `'${value.replaceAll("'", "''")}'`;
const needsVault = () => {
  if (!existsSync(SECRETS)) stop('Start the demo first: pnpm demo');
};

const COMMANDS = {
  async start() {
    if (!existsSync('apps/web/dist/index.html')) stop('Build the app first: pnpm build');
    const first = !existsSync(SECRETS);
    if (first) {
      writeFileSync(SECRETS, JSON.stringify(await localVars(ORIGIN)), { mode: 0o600 });
      writeFileSync(IMPORT, JSON.stringify(demoVault(), null, 2));
    }
    d1('migrations', 'apply', 'mcv-db');
    const vars = JSON.parse(readFileSync(SECRETS, 'utf8'));
    console.log(
      first
        ? `
A new, empty demo vault. Prepare it once:
  1. Open ${ORIGIN}/setup#token=${vars.SETUP_TOKEN}
  2. Create the vault. Use an invented email and a password for the demo only.
  3. In Settings, Import & export, import this file: ${IMPORT}
`
        : `\nYour demo vault: ${ORIGIN}\nTo start over: pnpm demo:reset\n`,
    );
    const flags = Object.entries(vars).flatMap(([key, value]) => ['--var', `${key}:${value}`]);
    const dev = ['dev', '--port', '8787', '--persist-to', STATE, '--log-level', 'error', ...flags];
    spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', ...dev], {
      stdio: 'inherit',
    }).on('exit', (code) => process.exit(code ?? 0));
  },

  reset() {
    for (const path of [STATE, SECRETS, ROW, IMPORT])
      rmSync(path, { recursive: true, force: true });
    console.log('\nThe demo vault is gone. Start a new one: pnpm demo\n');
  },

  /** Looks for a word in every column of every table. */
  search() {
    needsVault();
    const word = words.join(' ').trim();
    if (!word) stop('Usage: pnpm demo:search <word>');
    const tables = query(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB '_cf_*' AND name NOT GLOB 'sqlite_*'",
    );
    let hits = 0;
    for (const { name } of tables) {
      const rows = query(`SELECT * FROM "${name}"`);
      const found = rows.filter((row) =>
        JSON.stringify(row).toLowerCase().includes(word.toLowerCase()),
      );
      hits += found.length;
      console.log(
        `${String(found.length).padStart(5)} of ${String(rows.length).padEnd(5)} ${name}`,
      );
    }
    const [item] = query('SELECT envelope FROM vault_items LIMIT 1');
    if (item) console.log(`\nAn item, as the database holds it:\n${item.envelope.slice(0, 300)}…`);
    console.log(`\n"${word}" was found ${hits} times.\n`);
  },

  /** Removes one item behind the owner's back, like a dishonest server. */
  tamper() {
    needsVault();
    if (existsSync(ROW)) stop('Already done. To undo it: pnpm demo:repair');
    const [row] = query(
      'SELECT * FROM vault_items WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1',
    );
    if (!row) stop('The demo vault has no items yet.');
    writeFileSync(ROW, JSON.stringify(row));
    query(`DELETE FROM vault_items WHERE id = ${quote(row.id)}`);
    console.log('\nOne item was deleted from the database. Reload the page and unlock the vault.');
    console.log('Afterwards: pnpm demo:repair\n');
  },

  repair() {
    if (!existsSync(ROW)) stop('There is nothing to repair.');
    const row = JSON.parse(readFileSync(ROW, 'utf8'));
    query(
      `INSERT INTO vault_items (${Object.keys(row).join(', ')}) VALUES (${Object.values(row).map(quote).join(', ')})`,
    );
    rmSync(ROW);
    console.log('\nThe item is back. Reload the page and unlock the vault.\n');
  },
};

if (!Object.hasOwn(COMMANDS, command)) stop('Unknown command.');
await COMMANDS[command]();
