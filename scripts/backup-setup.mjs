/**
 * Sets up the weekly backup: a private GitHub repository that exports the database and
 * encrypts it. Safe to run again after it stopped half-way.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { generateHybridIdentity, identityToRecipient } from 'age-encryption';
import { stop, wrangler } from './wrangler.mjs';

const REPO = 'mycredvault-backups';
const keyFile = join(homedir(), 'mycredvault-backup-key.txt');

function gh(args, input) {
  const { status, stdout, stderr, error } = spawnSync('gh', args, { input, encoding: 'utf8' });
  if (error) stop('The GitHub CLI is missing. Install it: winget install GitHub.cli');
  return { ok: status === 0, out: stdout.trim(), problem: stderr.trim() };
}
function must(args, input) {
  const { ok, out, problem } = gh(args, input);
  if (!ok) stop(`GitHub said no. Nothing is lost, try again.\n${problem}`);
  return out;
}

const login = gh(['api', 'user', '--jq', '.login']);
if (!login.ok) stop('Sign in to GitHub first: gh auth login');
const repo = `${login.out}/${REPO}`;

const who = wrangler(['whoami', '--json']);
if (who.status !== 0) stop('Sign in to Cloudflare first: pnpm wrangler login');
const { accounts = [] } = JSON.parse(who.stdout);
const config = readFileSync('wrangler.toml', 'utf8');
const databaseId = /^database_id = "(.+)"$/m.exec(config)?.[1];
if (accounts.length !== 1 || !databaseId) {
  stop(`Expected one Cloudflare account and one database. Found ${accounts.length} account(s).`);
}
const accountId = accounts[0].id;

// Check first that nothing public is in the way.
const found = gh(['repo', 'view', repo, '--json', 'visibility', '--jq', '.visibility']);
if (found.ok && found.out !== 'PRIVATE')
  stop(`${repo} exists and is not private. Rename it first.`);

const ask = createInterface({ input: process.stdin, output: process.stdout });
const token = (await ask.question('Paste the Cloudflare token for D1, then press Enter: ')).trim();
ask.close();
const database = `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}`;
const test = await fetch(database, { headers: { Authorization: `Bearer ${token}` } }).catch(
  () => null,
);
if (!test?.ok) stop('That token cannot open the database. It needs: Account, D1, Edit.');

if (!existsSync(keyFile)) {
  const identity = await generateHybridIdentity();
  const lines = [
    '# The key that opens the backups of MyCredVault. Keep it offline, then delete this file.',
    '# Without it, no backup can be opened. It does not open the vault.',
    identity,
    '',
  ];
  writeFileSync(keyFile, lines.join('\n'), { flag: 'wx', mode: 0o600 });
}
const identity = /^AGE-SECRET-KEY-\S+$/m.exec(readFileSync(keyFile, 'utf8'))?.[0];
if (!identity) stop(`${keyFile} holds no key. Move it away and try again.`);
const recipient = await identityToRecipient(identity);

if (!found.ok) {
  must(['repo', 'create', repo, '--private', '--description', 'Encrypted backups of MyCredVault']);
}
/** Creates or replaces a file. The workflow goes last, once everything it needs is there. */
function put(path, content) {
  const sha = gh(['api', `repos/${repo}/contents/${path}`, '--jq', '.sha']);
  const body = {
    message: `Set up ${path}`,
    content: Buffer.from(content).toString('base64'),
    ...(sha.ok && { sha: sha.out }),
  };
  must(
    ['api', '-X', 'PUT', `repos/${repo}/contents/${path}`, '--input', '-'],
    JSON.stringify(body),
  );
}
must(['secret', 'set', 'CLOUDFLARE_API_TOKEN', '--repo', repo], token);
must(['secret', 'set', 'CLOUDFLARE_ACCOUNT_ID', '--repo', repo], accountId);
must(['variable', 'set', 'DATABASE_ID', '--repo', repo, '--body', databaseId]);
put('README.md', readFileSync('backup/README.md', 'utf8'));
put('recipient.txt', `${recipient}\n`);
put('.github/workflows/backup.yml', readFileSync('backup/backup.yml', 'utf8'));

// GitHub needs a moment before it knows a new workflow.
let started = false;
for (let i = 0; i < 12 && !started; i++) {
  await new Promise((resolve) => setTimeout(resolve, 5_000));
  started = gh(['workflow', 'run', 'backup.yml', '--repo', repo]).ok;
}
console.log(`
Done. ${started ? 'The first backup is running' : 'Start the first backup yourself'}:
  https://github.com/${repo}/actions

The key that opens the backups is in:
  ${keyFile}
Copy it to the place where you keep your other offline secrets. Test one backup with
"pnpm backup:check", then delete the file from this computer.
`);
