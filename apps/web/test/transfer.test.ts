import { ready, sealExport } from '@mcv/crypto';
import type { Item, ItemOf } from '@mcv/shared/vault';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseCsv, toCsv } from '../src/features/transfer/csv.ts';
import { contentOf, csvOf } from '../src/features/transfer/export.ts';
import {
  findDuplicates,
  fromRows,
  inspect,
  openMcv,
  type Parsed,
} from '../src/features/transfer/import.ts';
import { fromValues } from '../src/features/vault/item-types.ts';

beforeAll(ready);

const read = (text: string): Parsed => {
  const found = inspect(text);
  if (found.kind === 'ready') return found.parsed;
  if (found.kind === 'csv') return fromRows(found.rows, found.columns);
  throw new Error('encrypted');
};
const items = (parsed: Parsed) => parsed.entries.map(({ item }) => item);
const fields = (item: Item | undefined) =>
  item?.customFields.map(({ label, kind, value }) => [label, kind, value]);

describe('CSV', () => {
  it('reads quotes, line breaks and empty lines', () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, ""y""!","1\n2"\r\n\r\n,z')).toEqual([
      ['a', 'b'],
      ['x, "y"!', '1\n2'],
      ['', 'z'],
    ]);
  });
  it('writes what it can read', () => {
    const rows = [
      ['plain', ' space ', 'q"uote', 'a,b'],
      ['1\r\n2', '', "=cmd|'x'", 'न'],
    ];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
});

describe('importing', () => {
  it('a Chrome file', () => {
    const parsed = read(
      'name,url,username,password,note\nShop,https://shop.example/login,me,"p,w""d",hello\n,https://www.bare.example/,you,pw2,\n',
    );
    expect(parsed.source).toBe('browser');
    expect(items(parsed)).toMatchObject([
      { type: 'login', title: 'Shop', username: 'me', password: 'p,w"d', notes: 'hello' },
      { type: 'login', title: 'bare.example', urls: ['https://www.bare.example/'] },
    ]);
  });

  it('a Firefox file, keeping columns it does not know', () => {
    const parsed = read(
      '"url","username","password","httpRealm"\n"https://a.example","me","pw","realm"',
    );
    expect(parsed.source).toBe('browser');
    expect(fields(items(parsed)[0])).toEqual([['httpRealm', 'hidden', 'realm']]);
  });

  it('any other CSV, with folders', () => {
    const parsed = read(
      'Group,Title,Login Name,Password,URL,TOTP\nWork,Mail,me,pw,mail.example,broken!',
    );
    expect(parsed).toMatchObject({ source: 'csv', entries: [{ folder: 'Work' }] });
    const [mail] = items(parsed);
    expect(mail).toMatchObject({ title: 'Mail', username: 'me', urls: ['mail.example'] });
    expect(fields(mail)).toEqual([['One-time code', 'hidden', 'broken!']]);
  });

  it('a Bitwarden file', () => {
    const bitwarden = {
      encrypted: false,
      folders: [{ id: 'f', name: 'Bank' }],
      items: [
        {
          type: 1,
          name: 'Login',
          folderId: 'f',
          favorite: true,
          creationDate: '2020-01-02T00:00:00.000Z',
          fields: [
            { name: 'Pin', value: '42', type: 1 },
            { name: 'On', value: true, type: 2 },
          ],
          login: {
            uris: [{ uri: 'https://a.example' }, { uri: 'https://b.example' }],
            username: 'me',
            password: 'pw',
            totp: 'GEZDGNBVGY3TQOJQ',
            passwordRevisionDate: '2021-01-02T00:00:00.000Z',
          },
        },
        { type: 2, name: 'Note', notes: 'text' },
        {
          type: 3,
          name: 'Card',
          card: { number: '4111111111111111', expMonth: '4', expYear: '2031', code: '123' },
        },
        { type: 3, name: 'No number', card: { cardholderName: 'A B' } },
        { type: 4, name: 'Me', identity: { passportNumber: 'P1', firstName: 'A' } },
        { type: 5, name: 'Key', sshKey: { privateKey: 'private', publicKey: 'public' } },
        { type: 1, name: 'Gone', deletedDate: '2021-01-02T00:00:00.000Z', login: {} },
        { type: 2, name: 'Too long', notes: 'x'.repeat(70_000) },
      ],
    };
    const parsed = read(JSON.stringify(bitwarden));
    const [login, note, card, odd, identity, key] = items(parsed);
    expect(parsed).toMatchObject({ source: 'bitwarden', failed: ['Too long'] });
    expect(parsed.entries).toHaveLength(6);
    expect(parsed.entries[0]?.folder).toBe('Bank');
    expect(login).toMatchObject({
      favorite: true,
      createdAt: Date.UTC(2020, 0, 2),
      passwordUpdatedAt: Date.UTC(2021, 0, 2),
      urls: ['https://a.example', 'https://b.example'],
      totp: expect.stringMatching(/^otpauth:/) as string,
    });
    expect(fields(login)).toEqual([
      ['Pin', 'hidden', '42'],
      ['On', 'text', 'true'],
    ]);
    expect(note).toMatchObject({ type: 'note', notes: 'text' });
    expect(card).toMatchObject({ type: 'card', number: '4111111111111111' });
    expect(odd).toMatchObject({ type: 'note', title: 'No number' });
    expect(fields(odd)).toContainEqual(['holder', 'hidden', 'A B']);
    expect(fields(identity)).toContainEqual(['Passport number', 'text', 'P1']);
    expect(key).toMatchObject({ type: 'ssh', privateKey: 'private' });
  });

  it.each([
    ['{"encrypted":true}', 'encrypted'],
    ['{"a":1}', 'not from'],
    ['hello', 'no entries'],
    ['', 'no entries'],
  ])('explains why %j cannot be read', (text, reason) => {
    expect(() => inspect(text)).toThrow(reason);
  });

  it('finds duplicates in the vault and in the file', () => {
    const { entries } = read(
      'name,url,username,password\nA,a.example,me,1\nB,b.example,me,2\na ,x,me,1',
    );
    const vault = [{ id: '1', revision: 1, item: (entries[1] as (typeof entries)[0]).item }];
    expect(findDuplicates(entries, vault)).toEqual([false, true, true]);
    const trash = [
      { id: '1', revision: 1, item: { ...(vault[0] as (typeof vault)[0]).item, trashedAt: 1 } },
    ];
    expect(findDuplicates(entries, trash)).toEqual([false, false, true]);
  });
});

describe('exporting', () => {
  const login = fromValues('login', {
    title: 'Shop',
    username: 'me',
    password: 'pw',
    urls: 'a.example\nb.example',
    notes: 'n',
    folderId: 'f',
  }) as ItemOf<'login'>;
  const card = fromValues('card', { title: 'Card', number: '4111111111111111', expiry: '04/2031' });
  const vault = [{ ...login, attachments: ['x'] }, card, { ...login, trashedAt: 1 }];
  const content = contentOf(vault, [{ id: 'f', name: 'Home', color: 'sky' }], 0);

  it('an encrypted file opens only with its passphrase', () => {
    const file = sealExport('right', content);
    expect(file).not.toContain('Shop');
    expect(inspect(file).kind).toBe('mcv');
    const { entries, failed } = openMcv(file, 'right');
    expect(failed).toEqual([]);
    expect(entries).toEqual([
      { item: { ...login }, folder: 'Home' },
      { item: card, folder: undefined },
    ]);
    expect(() => openMcv(file, 'wrong')).toThrow('Wrong passphrase');
  });

  it('JSON can be imported again', () => {
    expect(read(JSON.stringify(content)).entries).toHaveLength(2);
    expect(() => read('{"app":"mycredvault"}')).toThrow('damaged');
  });

  it('CSV holds everything and can be imported again', () => {
    const text = csvOf(content);
    const [headers, shop, second] = parseCsv(text);
    expect(headers).toEqual('folder,type,name,url,username,password,totp,notes,fields'.split(','));
    expect(shop).toEqual([
      'Home',
      'login',
      'Shop',
      'a.example',
      'me',
      'pw',
      '',
      'n',
      'Website: b.example',
    ]);
    expect(second?.at(-1)).toBe('Card number: 4111111111111111\nExpiry (MM/YYYY): 04/2031');
    expect(items(read(text))[0]).toMatchObject({ type: 'login', title: 'Shop', password: 'pw' });
  });
});
