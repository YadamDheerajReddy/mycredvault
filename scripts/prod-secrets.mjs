/**
 * Creates the production secrets once and uploads them to Cloudflare.
 * Also writes them to a file in your home folder, for you to move offline.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { newOpaqueSetup, newSetupToken } from './local-vars.mjs';

const origin = 'https://mycredvault.dheerajr205.workers.dev';
const copy = join(homedir(), 'mycredvault-secrets.txt');

function stop(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}

function wrangler(args, input) {
  return spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', ...args], {
    input,
    encoding: 'utf8',
    env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' },
  });
}

// Replacing OPAQUE_SERVER_SETUP would lock the owner out for good, so never do it.
const list = wrangler(['secret', 'list', '--format', 'json']);
if (list.status !== 0) stop(`Could not reach Cloudflare. Run: pnpm wrangler login\n${list.stderr}`);
if (list.stdout.includes('OPAQUE_SERVER_SETUP')) {
  stop('The production secrets already exist. Nothing was changed.');
}
if (existsSync(copy)) stop(`${copy} already exists. Move it somewhere safe first.`);

const ask = createInterface({ input: process.stdin, output: process.stdout });
const turnstile = (await ask.question('Paste the Turnstile SECRET key, then press Enter: ')).trim();
ask.close();
if (!/^0x[\w-]{20,}$/.test(turnstile))
  stop('That does not look like a Turnstile secret key (0x…).');

const secrets = {
  OPAQUE_SERVER_SETUP: await newOpaqueSetup(),
  SETUP_TOKEN: newSetupToken(),
  TURNSTILE_SECRET: turnstile,
};
// Written first: if the upload worked but the copy failed, the copy would be lost.
writeFileSync(
  copy,
  [
    'MyCredVault production secrets. Keep offline, then delete this file.',
    'Without OPAQUE_SERVER_SETUP nobody can sign in again, not even with the right password.',
    '',
    ...Object.entries(secrets).map(([name, value]) => `${name}=${value}`),
    '',
    `Setup link (works once): ${origin}/setup#token=${secrets.SETUP_TOKEN}`,
    '',
  ].join('\n'),
  { flag: 'wx', mode: 0o600 },
);

const upload = wrangler(['secret', 'bulk'], JSON.stringify(secrets));
if (upload.status !== 0) {
  stop(`The upload failed, so delete ${copy} and try again.\n${upload.stderr}`);
}
console.log(`
Done. The secrets are on Cloudflare.

Your copy and your setup link are in:
  ${copy}
Move that file to a USB stick or print it, then delete it from this computer.
`);
