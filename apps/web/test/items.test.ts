import type { Item, ItemType } from '@mcv/shared/vault';
import { describe, expect, it } from 'vitest';
import {
  formFields,
  fromValues,
  hostOf,
  ITEM_TYPES,
  safeUrl,
  shownFields,
  subtitle,
  toValues,
  type Values,
} from '../src/features/vault/item-types.ts';
import { buildIndex, inCollection } from '../src/features/vault/search.ts';

const SEED =
  'otpauth://totp/Shop:me?issuer=Shop&secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&algorithm=SHA1&digits=6&period=30';
const CUSTOM = JSON.stringify([
  { id: 'c1', label: 'Branch', kind: 'text', value: 'Main road' },
  { id: 'c2', label: 'Door code', kind: 'hidden', value: 'qqzzkk' },
  { id: 'c3', label: 'Second code', kind: 'totp', value: SEED },
]);
const common = {
  customFields: CUSTOM,
  title: 'Title',
  notes: 'line 1\nline 2',
  folderId: 'f1',
  tags: 'a, b',
};
const FORMS: Record<ItemType, Values> = {
  login: {
    ...common,
    username: 'me',
    password: ' spaces kept ',
    urls: 'a.com\nhttps://b.com/x',
    totp: SEED,
  },
  note: common,
  card: {
    ...common,
    holder: 'A B',
    number: '4111111111111111',
    expiry: '04/2031',
    cvv: '123',
    pin: '9876',
  },
  bank: {
    ...common,
    bankName: 'State Bank',
    accountHolder: 'A B',
    accountNumber: '00998877665544',
    ifsc: 'SBIN0000001',
    upiId: 'me@upi',
    netbankingId: 'me1',
  },
  ssh: {
    ...common,
    host: 'server.example',
    privateKey: '-----BEGIN KEY-----\nvvwwxx\n-----END KEY-----\n',
    passphrase: 'yyzzjj',
    publicKey: 'ssh-ed25519 AAAA me',
  },
  wifi: { ...common, ssid: 'Home net', password: 'jjkkqq', security: 'wpa3' },
  license: { ...common, product: 'Editor', licenseKey: 'XXKK-QQZZ', email: 'me@example.com' },
  document: common,
  identity: {
    ...common,
    docKind: 'pan',
    fullName: 'A B',
    docNumber: 'ABCDE1234F',
    dob: '1990-01-31',
    issuedOn: '2010-02-01',
    expiresOn: '2040-02-01',
    address: 'Road 1\nCity',
  },
  apikey: {
    ...common,
    service: 'Cloud',
    key: 'zqjvxwk',
    secret: 'wvxjqzy',
    environment: 'staging',
    expiresOn: '2030-01-01',
  },
};
const make = (type: ItemType, change: Values = {}, previous?: Item) =>
  fromValues(type, { ...FORMS[type], ...change }, previous);

describe('forms', () => {
  it.each(ITEM_TYPES)('%s: nothing is lost between form and item', (type) => {
    expect(Object.keys(FORMS[type]).sort()).toEqual(
      formFields(type)
        .map((field) => field.name)
        .sort(),
    );
    const item = make(type);
    expect(toValues(item)).toEqual(FORMS[type]);
    expect(toValues(JSON.parse(JSON.stringify(item)) as Item)).toEqual(FORMS[type]);
  });

  it('names the field that is wrong', () => {
    const error = (type: ItemType, change: Values) => {
      try {
        make(type, change);
      } catch (failure) {
        return (failure as Error).message;
      }
      return 'accepted';
    };
    expect(error('note', { title: ' ' })).toContain('Title');
    expect(error('card', { number: '12' })).toContain('Card number');
    expect(error('card', { number: '4111-1111 1111 1111' })).toBe('accepted');
    expect(error('card', { expiry: '13/2030' })).toContain('Expiry');
    expect(error('card', { expiry: 'soon' })).toContain('Expiry');
    expect(error('card', { expiry: '4/31' })).toBe('accepted');
    expect(error('identity', { docKind: '' })).toContain('Document');
    expect(error('login', { totp: 'not a key!' })).toContain('One-time code');
    const broken = JSON.stringify([{ id: 'x', label: 'My code', kind: 'totp', value: '!' }]);
    expect(error('note', { customFields: broken })).toContain('My code');
  });

  it('keeps what the form does not show, and dates the password', () => {
    const old = {
      ...make('login'),
      favorite: true,
      colour: 'red',
      createdAt: 5,
      passwordUpdatedAt: 7,
    } as Item;
    expect(make('login', { title: 'New' }, old)).toMatchObject({
      title: 'New',
      favorite: true,
      colour: 'red',
      createdAt: 5,
      passwordUpdatedAt: 7,
    });
    const changed = make('login', { password: 'other' }, old);
    expect(changed.passwordUpdatedAt).toBeGreaterThan(7);
  });

  it('drops custom fields without a name and a value', () => {
    const empty = JSON.stringify([{ id: 'x', label: ' ', kind: 'text', value: '' }]);
    expect(make('note', { customFields: empty }).customFields).toEqual([]);
  });

  it('shows every field with a value, the custom ones too', () => {
    const shown = shownFields(make('wifi', { password: '' }));
    expect(shown.map(({ field }) => [field.label, field.kind])).toEqual([
      ['Network name', 'text'],
      ['Encryption', 'select'],
      ['Notes', 'multiline'],
      ['Branch', 'text'],
      ['Door code', 'secret'],
      ['Second code', 'totp'],
    ]);
  });
});

it('opens only web addresses', () => {
  expect(safeUrl('example.com/a')).toBe('https://example.com/a');
  expect(safeUrl('http://example.com')).toBe('http://example.com/');
  for (const bad of ['javascript:alert(1)', 'javascript://x%0aalert(1)', 'data:text/html,x', ''])
    expect(safeUrl(bad)).toBeNull();
  expect(hostOf('https://www.example.com/a')).toBe('example.com');
});

describe('lists and search', () => {
  const items = ITEM_TYPES.map((type, i) => ({
    id: String(i),
    revision: 1,
    item: make(type, { title: `My ${type} thing`, folderId: i < 2 ? 'f1' : '' }),
  }));
  const search = buildIndex(items, [{ id: 'f1', name: 'Household', color: 'sky' }]);
  const found = (query: string) =>
    search(query)
      .map(({ item }) => item.type)
      .sort();

  it('finds by prefix, typo, website, tag and folder', () => {
    expect(found('logi')).toContain('login');
    expect(found('idntity')).toEqual(['identity']);
    expect(found('b.com')).toContain('login');
    expect(found('househ')).toEqual(['login', 'note']);
    expect(found('my card')).toEqual(['card']);
    expect(found('door code')).toContain('wifi');
  });

  const MORE = [
    '00998877665544',
    'vvwwxx',
    'yyzzjj',
    'jjkkqq',
    'XXKK',
    'qqzzkk',
    'GEZDGNBVGY3TQOJQ',
  ];
  it('never finds by a secret', () => {
    for (const secret of [
      '4111111111111111',
      '9876',
      'ABCDE1234F',
      'zqjvxwk',
      'wvxjqzy',
      'spaces',
      ...MORE,
    ])
      expect(found(secret)).toEqual([]);
    expect(items.map(({ item }) => subtitle(item)).join()).not.toMatch(
      /ABCDE|411111|zqjvxwk|spaces|9988|vvww|jjkk|XXKK/,
    );
  });

  it('sorts items into the right lists', () => {
    const [login, note] = items as [(typeof items)[0], (typeof items)[0]];
    const entries = [
      { ...login, item: { ...login.item, favorite: true } },
      { ...note, item: { ...note.item, archived: true } },
      { ...note, item: { ...note.item, trashedAt: 1, favorite: true } },
    ];
    const count = (query: string) =>
      entries.filter((entry) => inCollection(entry, new URLSearchParams(query))).length;
    expect(count('')).toBe(1);
    expect(count('filter=favorites')).toBe(1);
    expect(count('filter=archive')).toBe(1);
    expect(count('filter=trash')).toBe(1);
    expect(count('type=login&folder=f1&tag=a')).toBe(1);
    expect(count('type=note')).toBe(0);
    expect(count('tag=zzz')).toBe(0);
  });
});
