/** A vault full of invented data, in the format of our own exports. */
import { randomBytes, randomInt, randomUUID } from 'node:crypto';

const DAY = 24 * 60 * 60_000;
const strong = () => `${randomBytes(12).toString('base64url')}#${randomInt(10, 100)}`;
const seed = () =>
  Array.from(randomBytes(32), (byte) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[byte & 31]).join('');

export function demoVault(now = Date.now()) {
  const ago = (days) => now - days * DAY;
  const day = (days) => new Date(now + days * DAY).toISOString().slice(0, 10);
  const folders = ['Work', 'Money', 'Home'].map((name) => ({ id: randomUUID(), name }));
  const [work, money, home] = folders.map(({ id }) => id);

  const item = (type, title, fields, days = 40) => ({
    schema: 1,
    type,
    title,
    tags: [],
    favorite: false,
    archived: false,
    customFields: [],
    attachments: [],
    createdAt: ago(days + 100),
    updatedAt: ago(days),
    ...fields,
  });
  const login = (title, site, password, fields = {}, days = 40) =>
    item(
      'login',
      title,
      {
        username: 'maya.demo@example.com',
        urls: [`https://${site}`],
        password,
        passwordUpdatedAt: ago(days),
        ...fields,
      },
      days,
    );

  // What the Security Score should find: reused, weak and breached, old.
  const reused = 'Sunflower-River-82';
  return {
    app: 'mycredvault',
    v: 1,
    exportedAt: new Date(now).toISOString(),
    folders,
    items: [
      login('GitHub', 'github.com', strong(), {
        username: 'maya-demo',
        totp: seed(),
        favorite: true,
        folderId: work,
        tags: ['code'],
      }),
      login('Google', 'accounts.google.com', strong(), { totp: seed(), favorite: true }),
      login('Figma', 'figma.com', reused, { folderId: work }),
      login('Notion', 'notion.so', reused, { folderId: work }),
      login('Old forum', 'forum.example.com', 'password123', { username: 'maya' }, 900),
      login('Netflix', 'netflix.com', 'Netflix2021', { folderId: home }, 800),
      login('Amazon', 'amazon.in', strong(), { folderId: home }, 500),
      login('IRCTC', 'irctc.co.in', strong(), { username: 'mayademo', tags: ['travel'] }),
      login('Spotify', 'spotify.com', strong(), { folderId: home }),
      login('AWS console', 'aws.amazon.com', strong(), { totp: seed(), folderId: work }),
      item('card', 'Everyday card', {
        holder: 'MAYA DEMO',
        number: '4111111111111111', // the test number of every payment provider
        expMonth: 8,
        expYear: new Date(now).getFullYear() + 2,
        cvv: '123',
        network: 'Visa',
        folderId: money,
        favorite: true,
      }),
      item('bank', 'Salary account', {
        bankName: 'Demo Bank',
        accountHolder: 'Maya Demo',
        accountNumber: '000011112222',
        ifsc: 'DEMO0000001',
        upiId: 'maya@demo',
        folderId: money,
      }),
      item('identity', 'Passport', {
        docKind: 'passport',
        fullName: 'Maya Demo',
        docNumber: 'Z0000000',
        issuedOn: day(-3620),
        expiresOn: day(30),
      }),
      item('identity', 'PAN card', {
        docKind: 'pan',
        fullName: 'Maya Demo',
        docNumber: 'ABCDE1234F',
        folderId: money,
      }),
      item('apikey', 'Weather API', {
        service: 'Weather service',
        key: `demo-${randomBytes(16).toString('hex')}`,
        environment: 'dev',
        expiresOn: day(20),
        folderId: work,
      }),
      item('wifi', 'Home Wi-Fi', {
        ssid: 'Demo-Home',
        password: 'mango-lantern-orbit-7',
        security: 'wpa3',
        folderId: home,
      }),
      item('license', 'Photo editor', {
        product: 'Photo editor 12',
        licenseKey: 'DEMO-0000-1111-2222',
        email: 'maya.demo@example.com',
      }),
      item('note', 'Locker at the gym', { notes: 'Number 118\nCode 4-27-9', folderId: home }),
      item('document', 'Rental agreement', { notes: 'Signed copy attached.', folderId: home }),
    ],
  };
}
