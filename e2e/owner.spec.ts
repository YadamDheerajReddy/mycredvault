import AxeBuilder from '@axe-core/playwright';
import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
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
const sent: string[] = [];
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

/** No accessibility problems axe can find, with the contrast of both themes. */
async function accessible(name: string) {
  for (const theme of ['light', 'dark']) {
    await page.evaluate((value) => (document.documentElement.dataset.theme = value), theme);
    await page.waitForTimeout(400); // colours and entrances are animated
    await shot(`${name}-${theme}`);
    const { violations } = await new AxeBuilder({ page }).analyze();
    const found = violations.map(({ id, nodes }) => ({ id, at: nodes.map((n) => n.html) }));
    expect(found, `${name}, ${theme}`).toEqual([]);
  }
}
const width = () => page.evaluate(() => document.documentElement.scrollWidth);

const authenticator = (transport: 'internal' | 'usb') => ({
  protocol: 'ctap2' as const,
  transport,
  hasResidentKey: true,
  hasUserVerification: true,
  isUserVerified: true,
  automaticPresenceSimulation: true,
});

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  page = await context.newPage();
  page.on('request', (request) => sent.push(request.url(), request.postData() ?? ''));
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
    options: authenticator('internal'),
  }));
});
test.afterAll(() => context.close());

test('nothing opens without the right link or a session', async () => {
  await page.goto('/');
  await expect(heading('Open your vault')).toBeVisible();
  await accessible('login');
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
  await expect(heading('All items')).toBeVisible();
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
  await expect(heading('All items')).toBeVisible();
});

test('lock, then unlock', async () => {
  await page.keyboard.press('l');
  await expect(heading('Vault locked')).toBeVisible();
  await unlock(WRONG);
  await expect(page.getByRole('alert')).toContainText('That password is incorrect.');
  await accessible('lock');
  await unlock();
  await expect(page).toHaveURL('/app/vault');
});

// In every text field of every item type. It must never leave the browser readable.
const CANARY = `CANARY-${randomBytes(8).toString('hex')}`;
const CARD = '4929381332664295';

const option = (name: string) => page.getByRole('link', { name, exact: true });
const item = (name: string, where = page) => where.getByRole('link', { name: new RegExp(name) });
const toast = (text: string) => expect(page.getByRole('status').getByText(text)).toBeVisible();

async function newItem(type: string, fields: Record<string, string>) {
  await page.keyboard.press('n');
  await option(type).click();
  for (const [label, value] of Object.entries(fields)) {
    const field = page.locator('#detail').getByLabel(label, { exact: true });
    if (value.startsWith('option:')) await field.selectOption(value.slice(7));
    else await field.fill(value);
  }
  await click('Save');
  await expect(heading(fields['Title *'] ?? '')).toBeVisible();
}

test('adds every type of item', async () => {
  await click('New folder');
  await page.getByLabel('Folder name').fill(`${CANARY} folder`);
  await click('Save folder');
  const common = {
    Notes: `${CANARY} notes\nline two`,
    Folder:
      'option:' +
      (await page.getByRole('link', { name: 'folder' }).getAttribute('href'))?.split('=')[1],
    Tags: `${CANARY} tag, home`,
  };
  await newItem('Note', { 'Title *': `${CANARY} note`, ...common });
  await newItem('Card', {
    'Title *': `${CANARY} card`,
    'Name on card': `${CANARY} holder`,
    'Card number *': '4929 3813 3266 4295',
    'Expiry (MM/YYYY) *': '04/2031',
    CVV: '739',
    PIN: CANARY.slice(-12),
    ...common,
  });
  await newItem('Identity', {
    'Title *': `${CANARY} identity`,
    'Document *': 'option:passport',
    'Full name *': `${CANARY} name`,
    'Document number *': `${CANARY} number`,
    'Date of birth': '1990-01-31',
    'Issued on': '2020-02-01',
    'Expires on': '2030-02-01',
    Address: `${CANARY} address`,
    ...common,
  });
  await newItem('API key', {
    'Title *': `${CANARY} api`,
    'Service *': `${CANARY} service`,
    'Key *': `${CANARY} key`,
    Secret: `${CANARY} secret`,
    Environment: 'option:prod',
    'Expires on': '2031-01-01',
    ...common,
  });
  await newItem('Login', {
    'Title *': `${CANARY} login`,
    'Username or email': `${CANARY}@example.com`,
    Password: `${CANARY} password`,
    Websites: `${CANARY}.example.com\njavascript:alert(1)`,
    ...common,
  });
  await shot('9-items');
  await expect(page.getByText('5 items')).toBeVisible();
  await expect(page.getByRole('link', { name: `${CANARY}.example.com` })).toHaveAttribute(
    'rel',
    'noopener noreferrer',
  );
  await expect(page.getByRole('link', { name: 'javascript' })).toHaveCount(0);
});

test('shows, copies and generates secrets', async () => {
  const main = page.locator('#detail');
  await expect(main.getByText(`${CANARY} password`)).toHaveCount(0);
  await click('Show Password');
  await expect(main.getByText(`${CANARY} password`)).toBeVisible();
  await click('Copy Password');
  await toast('Copied. Clears in 20 seconds.');
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  expect(await clipboard()).toBe(`${CANARY} password`);

  await page.keyboard.press('e');
  await click('Generate');
  await expect(page.getByLabel('Generated value', { exact: true })).toHaveText(/^\S{20}$/);
  await click('Use this one');
  const field = main.getByLabel('Password', { exact: true });
  await expect(field).toHaveValue(/^\S{20}$/);
  const generated = await field.inputValue();

  // Locking clears the clipboard and keeps the unsaved form.
  await click('Lock');
  await expect(heading('Vault locked')).toBeVisible();
  await expect.poll(clipboard).toBe('');
  await unlock();
  await expect(page.getByText('Your unsaved changes were kept')).toBeVisible();
  await expect(field).toHaveValue(generated);
  await click('Save');
  await toast('Saved');
  await expect(main.getByText('Version 2')).toBeVisible();
});

test('finds, sorts and deletes items', async () => {
  await click('Favourite');
  await page.getByRole('link', { name: /^Favourites/ }).click();
  await expect(page.getByText('1 item', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: /^All items/ }).click();

  const search = page.getByRole('searchbox', { name: 'Search' });
  await page.keyboard.press('/');
  await expect(search).toBeFocused();
  await page.keyboard.type('pasport');
  await expect(page.getByText('1 item', { exact: true })).toBeVisible();
  await search.fill(CARD);
  await expect(page.getByText('Nothing matches your search.')).toBeVisible();
  await search.fill('');

  await item(`${CANARY} note`).click();
  await click('Delete');
  await click('Move to trash');
  await expect(page.getByText('4 items')).toBeVisible();
  await click('Undo');
  await expect(page.getByText('5 items')).toBeVisible();
  await item(`${CANARY} note`).click();
  await click('Delete');
  await click('Move to trash');
  await page.getByRole('link', { name: /^Trash/ }).click();
  await item(`${CANARY} note`).click();
  await click('Delete forever');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete forever' }).click();
  await toast('Deleted');
  await expect(page.getByText('Nothing here yet.')).toBeVisible();
  await page.getByRole('link', { name: /^All items/ }).click();
  await expect(page.getByText('4 items')).toBeVisible();
});

test('a second passkey can be added', async () => {
  await page.getByRole('link', { name: 'Add a second one' }).click();
  await page.getByLabel('Name for the new passkey').fill('My phone');
  // The first device may not be registered twice.
  await click('Add a passkey');
  await expect(page.getByRole('alert')).toContainText(/already has a passkey|cancelled/);
  const { authenticatorId: second } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: authenticator('usb'),
  });
  await click('Add a passkey');
  await expect(page.getByText('My phone')).toBeVisible();
  await shot('10-settings');
  await cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId: second });
  await page.getByRole('link', { name: /^All items/ }).click();
  await expect(page.getByText('You have only one passkey')).toHaveCount(0);
});

test('two browsers share the vault and settle a conflict', async ({ browser }) => {
  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  const otherCdp = await otherContext.newCDPSession(other);
  await otherCdp.send('WebAuthn.enable');
  const { authenticatorId: id } = await otherCdp.send('WebAuthn.addVirtualAuthenticator', {
    options: authenticator('internal'),
  });
  const { credentials } = await cdp.send('WebAuthn.getCredentials', { authenticatorId });
  for (const credential of credentials)
    await otherCdp.send('WebAuthn.addCredential', { authenticatorId: id, credential });

  await other.goto('/');
  await other.getByLabel('Email').fill(EMAIL);
  await other.getByLabel('Master password').fill(PASSWORD);
  await other.getByRole('button', { name: 'Continue' }).click();
  await item(`${CANARY} api`, other).click();
  await other.getByRole('link', { name: 'Edit', exact: true }).click();
  await other.getByLabel('Service *').fill('Service from the other browser');
  await other.getByLabel('Key *', { exact: true }).fill('key from the other browser');

  // Meanwhile, the first browser changes the same item and another one.
  await item(`${CANARY} api`).click();
  await expect(heading(`${CANARY} api`)).toBeVisible();
  await page.keyboard.press('e');
  await page.getByLabel('Service *').fill('Service from the first browser');
  await click('Save');
  await toast('Saved');

  await other.getByRole('button', { name: 'Save', exact: true }).click();
  const dialog = other.getByRole('dialog');
  await expect(dialog.getByText('This item was changed on another device')).toBeVisible();
  await expect(dialog.getByText('key from the other browser')).toHaveCount(0);
  if (process.env.SHOTS) await other.screenshot({ path: `${process.env.SHOTS}/11-conflict.png` });
  await dialog.getByRole('group', { name: 'Service' }).getByLabel('Latest').check();
  await dialog.getByRole('button', { name: 'Save merged' }).click();
  await expect(other.getByText('Version 3')).toBeVisible();
  await otherContext.close();

  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await expect(page.getByText('Version 3')).toBeVisible();
  const main = page.locator('#detail');
  await expect(main.getByText('Service from the first browser')).toBeVisible();
  await click('Show Key');
  await expect(main.getByText('key from the other browser')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('works on a phone', async () => {
  await page.setViewportSize({ width: 360, height: 740 });
  expect(await width()).toBe(360);
  await shot('12-phone-item');
  await page.getByRole('link', { name: 'Back to the list' }).click();
  await expect(page.getByText('4 items')).toBeVisible();
  expect(await width()).toBe(360);
  await shot('13-phone-list');
  await click('More');
  await page
    .getByRole('dialog')
    .getByRole('link', { name: /^Cards/ })
    .click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('1 item', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByRole('link', { name: /^All items/ }).click();
});

test('the palette copies a password in three steps', async () => {
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  await page.keyboard.press('Control+k');
  const box = page.getByRole('combobox', { name: 'Search items and commands' });
  await expect(box).toBeFocused();
  await page.keyboard.type('login');
  await expect(page.getByRole('dialog').getByRole('option', { selected: true })).toContainText(
    `${CANARY} login`,
  );
  await accessible('palette');
  await page.keyboard.press('Tab');
  await expect.poll(clipboard).toBe(`${CANARY}@example.com`);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(clipboard).toMatch(/^\S{20}$/);

  await page.keyboard.press('Control+k');
  await page.keyboard.type('generate');
  await page.keyboard.press('Enter');
  await expect(heading('Generator')).toBeVisible();

  // The keyboard alone, in the list.
  await page.keyboard.press('/');
  await expect(page.getByRole('searchbox', { name: 'Search' })).toBeFocused();
  await item(`${CANARY} api`).focus();
  await page.keyboard.press('Control+c');
  await expect.poll(clipboard).toBe('key from the other browser');
});

test('makes passwords and passphrases', async () => {
  await page.getByRole('link', { name: 'Generator' }).click();
  const value = page.getByLabel('Generated value', { exact: true });
  await expect(value).toHaveText(/^\S{20}$/);
  await page.getByLabel('Length').fill('64');
  await expect(value).toHaveText(/^\S{64}$/);
  await page.getByLabel(/^Symbols/).uncheck();
  await expect(value).toHaveText(/^[A-Za-z\d]{64}$/);
  await page.getByText('Passphrase', { exact: true }).click();
  await expect(value).toHaveText(/^([a-z-]+-){5}[a-z-]+$/);
  const first = await value.innerText();
  await click('Make another');
  await expect(value).not.toHaveText(first);
  await expect(page.locator('#detail').getByText(first)).toBeVisible();
  await accessible('generator');
});

test('X-Ray Mode shows what the server holds', async () => {
  await page.getByRole('link', { name: /^All items/ }).click();
  await item(`${CANARY} card`).click();
  await click('X-Ray');
  const record = page.getByLabel('Database record');
  await expect(record).toContainText('"wrapped_key"');
  await expect(record).toContainText('xc20p');
  await expect(record).not.toContainText(CANARY);
  await expect(page.getByText(/bytes of noise/)).toBeVisible();
  await accessible('xray');
  await click('X-Ray');
});

test('the Security Score finds weak, reused and breached passwords', async () => {
  const leaked = 'password1';
  for (const name of ['first', 'second']) {
    await newItem('Login', { 'Title *': `${name} site`, Password: leaked, Websites: 'a.example' });
  }
  await page.getByRole('link', { name: /^Security/ }).click();
  const tile = (name: string) => page.locator('#detail').getByRole('link', { name });
  await expect(tile('Reused')).toContainText('2');
  await expect(tile('Weak')).toContainText('2');
  await expect(tile('Breached')).toContainText('Not checked yet');
  await expect(page.getByRole('img', { name: /Security Score 86 out of 100/ })).toBeVisible();

  const hash = createHash('sha1').update(leaked).digest('hex').toUpperCase();
  const asked: string[] = [];
  await page.route('**/api/tools/pwned/*', (route) => {
    asked.push(route.request().url().split('/').at(-1) ?? '');
    return route.fulfill({ body: `${'0'.repeat(35)}:0\r\n${hash.slice(5)}:2413945` });
  });
  await click('Check 2 passwords');
  await expect(tile('Breached')).toContainText('2');
  expect(asked).toHaveLength(2);
  expect(asked).toContain(hash.slice(0, 5));
  await page.unroute('**/api/tools/pwned/*');
  await expect(page.getByText('Change 2 breached passwords')).toBeVisible();
  await accessible('security');

  await page.getByRole('link', { name: 'Show them' }).click();
  await expect(heading('Breached passwords')).toBeVisible();
  await expect(page.getByText('2 items')).toBeVisible();
  await accessible('filtered');
  for (const name of ['first', 'second']) {
    await item(`${name} site`).click();
    await click('Delete');
    await click('Move to trash');
    await toast('Moved to the trash');
  }
});

test('matches the design on every width, in both themes', async () => {
  await page.goto('/app/settings');
  await unlock();
  await expect(heading('Settings')).toBeVisible();
  await page.getByText('Light', { exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(heading('Vault locked')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await unlock();
  await expect(page).toHaveURL('/app/settings');
  await page.getByText('Dark', { exact: true }).click();
  await accessible('settings');

  for (const size of [375, 820, 1440]) {
    await page.setViewportSize({ width: size, height: 900 });
    for (const name of ['Generator', 'Security', 'Vault']) {
      const link = size === 1440 && name === 'Vault' ? /^All items/ : new RegExp(`^${name}`);
      await page.getByRole('link', { name: link }).first().click();
      expect(await width(), `${name} at ${size}`).toBe(size);
      await accessible(`${name}-${size}`);
    }
    await item(`${CANARY} login`).click();
    expect(await width()).toBe(size);
    if (size < 1280)
      // and nothing covers it
      await page.getByRole('link', { name: 'Back to the list' }).click({ trial: true });
    await accessible(`item-${size}`);
    await page.keyboard.press('e');
    await expect(heading('Edit login')).toBeVisible();
    await accessible(`edit-${size}`);
    await click('Cancel');
    await expect(heading(`${CANARY} login`)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL('/app/vault');
  }
  await page.setViewportSize({ width: 1280, height: 720 });
});

test('a server that hides an item is caught', async () => {
  await page.route('**/api/vault/sync*', async (route) => {
    const response = await route.fetch();
    const json = (await response.json()) as { data: { items: unknown[] } };
    json.data.items.pop();
    await route.fulfill({ response, json });
  });
  await click('Lock');
  await unlock();
  await expect(page.getByRole('alert')).toContainText('failed its integrity check');
  await expect(page.getByRole('button', { name: 'New', exact: true })).toBeDisabled();
  await shot('14-tampered');
  await page.unroute('**/api/vault/sync*');
  await click('Lock');
  await unlock();
  await expect(page.getByText('4 items')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('canary: nothing readable reaches the server', () => {
  const text = [CANARY, CANARY.slice(-12), CARD];
  // Base64 looks different depending on where in a group of 3 bytes the text starts.
  const encoded = text.flatMap((marker) =>
    [0, 1, 2].map((shift) => {
      const base64 = Buffer.from('x'.repeat(shift) + marker).toString('base64url');
      return base64.slice(shift ? 4 : 0, -4);
    }),
  );
  const markers = [...text, ...encoded];
  const find = (haystack: string) => markers.filter((marker) => haystack.includes(marker));
  expect(find(`x${Buffer.from(`ab${CANARY}`).toString('base64url')}x`)).not.toEqual([]);

  expect(sent.filter((each) => each.includes('"op":"put"')).length).toBeGreaterThan(5);
  expect(find(sent.join('\n'))).toEqual([]);

  const folder = '.wrangler/e2e/v3/d1/miniflare-D1DatabaseObject';
  const files = readdirSync(folder);
  let rows = 0;
  for (const name of files) {
    const path = `${folder}/${name}`;
    expect(find(readFileSync(path, 'latin1')), name).toEqual([]);
    if (!name.endsWith('.sqlite') || name === 'metadata.sqlite') continue;
    const db = new DatabaseSync(path, { readOnly: true });
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
    for (const { name: table } of tables) {
      if (String(table).startsWith('_cf')) continue;
      const content = db.prepare(`SELECT * FROM "${String(table)}"`).all();
      if (table === 'vault_items') rows += content.length;
      expect(find(JSON.stringify(content)), String(table)).toEqual([]);
    }
    db.close();
  }
  expect(rows).toBe(7); // four items, two in the trash and the list of folders
});

test('locks by itself when idle or after sleep', async () => {
  await click('Lock');
  await page.clock.install();
  await unlock();
  await expect(heading('All items')).toBeVisible();
  await page.clock.runFor('04:50');
  await expect(heading('All items')).toBeVisible();
  await page.clock.runFor('00:15');
  await expect(page.getByText('Locked after 5 minutes of inactivity.')).toBeVisible();

  await page.clock.resume();
  await unlock();
  await expect(heading('All items')).toBeVisible();
  await page.clock.fastForward('10:00');
  await expect(page.getByText(/went to sleep/)).toBeVisible();

  // Unlocking now also asks for the passkey. The second browser used a copy of it, so
  // this one's counter is behind and the server suspects a clone.
  await unlock();
  await expect(page.getByRole('alert')).toContainText("We couldn't verify that passkey.");
  const { credentials } = await cdp.send('WebAuthn.getCredentials', { authenticatorId });
  await cdp.send('WebAuthn.clearCredentials', { authenticatorId });
  for (const credential of credentials) {
    const caughtUp = { ...credential, signCount: credential.signCount + 100 };
    await cdp.send('WebAuthn.addCredential', { authenticatorId, credential: caughtUp });
  }
  await unlock();
  await expect(heading('All items')).toBeVisible();
});

test('the browser keeps no secret, and nothing broke the security policy', async () => {
  const stored = await page.evaluate(async () => {
    const names = (await indexedDB.databases()).map((db) => db.name);
    return { names, local: localStorage.length, session: sessionStorage.length };
  });
  expect(stored).toEqual({ names: ['mcv'], local: 0, session: 0 });
  expect(problems).toEqual([]);
});
