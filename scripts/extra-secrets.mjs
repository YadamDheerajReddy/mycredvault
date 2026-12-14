/**
 * Uploads the optional production secrets: the key for the sign-in authenticator and
 * the key for email alerts. Safe to run again. Never touches the other secrets.
 */
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { stop, wrangler } from './wrangler.mjs';

const list = wrangler(['secret', 'list', '--format', 'json']);
if (list.status !== 0) stop(`Could not reach Cloudflare. Run: pnpm wrangler login\n${list.stderr}`);
const existing = new Set(JSON.parse(list.stdout).map(({ name }) => name));

const ask = createInterface({ input: process.stdin, output: process.stdout });
const question = async (text) => (await ask.question(text)).trim();

const secrets = {};
// A new key would make the stored authenticator useless, so keep the one that is there.
if (existing.has('TOTP_SEAL_KEY')) console.log('TOTP_SEAL_KEY exists already. It stays.');
else secrets.TOTP_SEAL_KEY = randomBytes(32).toString('base64url');

const resend = await question('Paste your Resend API key, or press Enter to skip email alerts: ');
if (resend) {
  if (!/^re_\w{10,}$/.test(resend)) stop('That does not look like a Resend key (re_…).');
  secrets.RESEND_API_KEY = resend;
  const email = await question(
    'Email address of your Resend account, or press Enter if you sign in to the vault with it: ',
  );
  if (email) {
    if (!/^\S+@\S+\.\S+$/.test(email)) stop('That does not look like an email address.');
    secrets.ALERT_EMAIL = email;
  }
}
ask.close();

const names = Object.keys(secrets);
if (names.length === 0) stop('Nothing to upload.');
const upload = wrangler(['secret', 'bulk'], JSON.stringify(secrets));
if (upload.status !== 0) stop(`The upload failed. Nothing is lost, try again.\n${upload.stderr}`);
console.log(`\nDone. On Cloudflare now: ${names.join(', ')}\n`);
