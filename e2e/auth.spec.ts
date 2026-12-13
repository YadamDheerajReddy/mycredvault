import { type BrowserContext, type CDPSession, expect, type Page, test } from '@playwright/test';

/** The whole owner journey, against the production build with its real CSP. */
test.describe.configure({ mode: 'serial' });

const EMAIL = 'owner@example.com';
const PASSWORD = 'plywood-quartz-ember-talon-mosaic-drift';
const WRONG = 'this is not the password';

let context: BrowserContext;
let page: Page;
let cdp: CDPSession;
const problems: string[] = [];
const shot = async (name: string) =>
  process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));

const passkeyPrompt = (accept: boolean, authenticatorId: string) =>
  cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: accept });
let authenticatorId: string;

const heading = (name: string) => page.getByRole('heading', { name });
const password = () => page.getByLabel('Master password');
const click = (name: string) => page.getByRole('button', { name, exact: true }).click();

async function submitLogin(secret: string) {
  await password().fill(secret);
  await click('Continue'); // waits for Turnstile to enable it
}
async function unlock(secret = PASSWORD) {
  await password().fill(secret);
  await click('Unlock');
}

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext();
  page = await context.newPage();
  page.on('console', (message) => {
    // Failed requests are part of these tests. Anything else is a bug.
    const ours = message.location().url.startsWith('http://localhost');
    if (message.type() === 'error' && ours && !message.text().startsWith('Failed to load resource'))
      problems.push(message.text());
  });
  page.on('pageerror', (error) => problems.push(String(error)));
  cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  ({ authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  }));
});
test.afterAll(() => context.close());

test('nothing opens without the right link or a session', async () => {
  await page.goto('/');
  await expect(heading('Open your vault')).toBeVisible();
  await page.goto('/app/vault');
  await expect(page).toHaveURL('/login');
  await page.goto('/setup#token=wrong');
  await expect(heading('Setup is closed')).toBeVisible();
});

test('setup: password, passkey and Recovery Kit', async () => {
  await page.goto('about:blank');
  await page.goto(`/setup#token=${process.env.SETUP_TOKEN}`);
  await shot('1-welcome');
  await click('Create my vault');
  expect(new URL(page.url()).hash).toBe('');

  await page.getByLabel('Email').fill(EMAIL);
  const next = page.getByRole('button', { name: 'Continue' });
  await password().fill('password1234');
  await expect(page.getByText('Easy to guess')).toBeVisible();
  await expect(next).toBeDisabled();
  await click('Generate a passphrase for me');
  await expect(page.getByText(/^Very strong/)).toBeVisible();
  expect(await password().inputValue()).toMatch(/^[a-z]+(\W[a-z]+){5}$/);

  await password().fill(PASSWORD);
  await page.getByLabel('Type it again').fill(WRONG);
  await next.click();
  await expect(page.getByRole('alert')).toContainText("don't match");
  await page.getByLabel('Type it again').fill(PASSWORD);
  await shot('2-password');
  await next.click();

  await expect(heading('Add a passkey')).toBeVisible();
  await passkeyPrompt(false, authenticatorId);
  await click('Add a passkey');
  await expect(page.getByRole('alert')).toContainText('cancelled');
  await passkeyPrompt(true, authenticatorId);
  await click('Add a passkey');
  await expect(heading('Passkey added')).toBeVisible();
  await shot('3-passkey');
  await click('Continue');

  await click('I have saved it');
  await page.getByLabel('Group 3').fill('0000');
  await page.getByLabel('Group 9').fill('0000');
  await click('Open my vault');
  await expect(page.getByRole('alert')).toContainText("don't match");
});

test('closing the page before saving the Recovery Key makes a new one', async () => {
  await page.goto('/app/vault');
  await expect(page).toHaveURL('/lock');
  await unlock();
  await expect(heading('Save your Recovery Key')).toBeVisible();
  const groups = page.locator('[data-group]');
  await expect(groups).toHaveText(Array(13).fill(/^[0-9A-Z]{4}$/) as RegExp[]);
  const [third, ninth] = [await groups.nth(2).innerText(), await groups.nth(8).innerText()];
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.setViewportSize({ width: 1280, height: 720 });
  await shot('4-recovery');
  await click('I have saved it');
  await page.getByLabel('Group 3').fill(third.toLowerCase());
  await page.getByLabel('Group 9').fill(ninth);
  await click('Open my vault');
  await expect(heading('Your vault is open')).toBeVisible();
  await shot('5-vault');
});

test('logout, then login', async () => {
  await click('Sign out');
  await expect(heading('Open your vault')).toBeVisible();
  await expect(page.getByLabel('Email')).toHaveValue(EMAIL);

  await submitLogin(WRONG);
  await expect(page.getByRole('alert')).toContainText('Email or password is incorrect.');
  await shot('6-login');

  await passkeyPrompt(false, authenticatorId);
  await submitLogin(PASSWORD);
  await expect(page.getByRole('alert')).toContainText('Passkey check was cancelled.');
  await shot('7-confirm');
  await passkeyPrompt(true, authenticatorId);
  await click('Try again');
  await expect(heading('Your vault is open')).toBeVisible();
});

test('lock, then unlock', async () => {
  await page.keyboard.press('l');
  await expect(heading('Vault locked')).toBeVisible();
  await unlock(WRONG);
  await expect(page.getByRole('alert')).toContainText('That password is incorrect.');
  await shot('8-lock');
  await unlock();
  await expect(page).toHaveURL('/app/vault');
});

test('locks by itself when idle or after sleep', async () => {
  await click('Lock');
  await page.clock.install();
  await unlock();
  await expect(heading('Your vault is open')).toBeVisible();
  await page.clock.runFor('04:50');
  await expect(heading('Your vault is open')).toBeVisible();
  await page.clock.runFor('00:15');
  await expect(page.getByText('Locked after 5 minutes of inactivity.')).toBeVisible();

  await page.clock.resume();
  await unlock();
  await expect(heading('Your vault is open')).toBeVisible();
  await page.clock.fastForward('10:00');
  await expect(page.getByText(/went to sleep/)).toBeVisible();
  await unlock(); // also asks for the passkey
  await expect(heading('Your vault is open')).toBeVisible();
});

test('the browser keeps no secret, and nothing broke the security policy', async () => {
  const stored = await page.evaluate(async () => {
    const names = (await indexedDB.databases()).map((db) => db.name);
    return { names, local: localStorage.length, session: sessionStorage.length };
  });
  expect(stored).toEqual({ names: ['mcv'], local: 0, session: 0 });
  expect(problems).toEqual([]);
});
