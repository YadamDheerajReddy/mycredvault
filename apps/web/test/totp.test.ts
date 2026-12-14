import { expect, it } from 'vitest';
import {
  codeAt,
  grouped,
  loginSeed,
  parseTotp,
  seedsOf,
} from '../src/features/authenticator/totp.ts';
import { fromValues } from '../src/features/vault/item-types.ts';

// The test vectors of RFC 6238, appendix B.
const KEYS = {
  SHA1: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
  SHA256: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZA====',
  SHA512:
    'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNA=',
};
it.each([
  ['SHA1', 59, '94287082'],
  ['SHA256', 59, '46119246'],
  ['SHA512', 59, '90693936'],
  ['SHA1', 1111111109, '07081804'],
  ['SHA256', 20000000000, '77737706'],
] as const)('%s at %i', (algorithm, second, code) => {
  const uri = `otpauth://totp/Test?secret=${KEYS[algorithm]}&algorithm=${algorithm}&digits=8`;
  const parsed = parseTotp(uri);
  expect(codeAt(parsed ?? '', second * 1000)).toEqual({
    code,
    left: 30 - (second % 30),
    period: 30,
  });
});

it('accepts what sites show', () => {
  const uri = parseTotp('  gezd gnbv-gy3t qojq gezd gnbv gy3t qojq ');
  expect(codeAt(uri ?? '', 59_000)?.code).toBe('287082');
  expect(parseTotp(uri ?? '')).toBe(uri);
  const slow = parseTotp('otpauth://totp/a?secret=GEZDGNBVGY3TQOJQ&period=60');
  expect(codeAt(slow ?? '', 30_000)).toMatchObject({ left: 30, period: 60 });
});

it.each([
  '',
  'A',
  'hello 189!',
  'https://x.example',
  'otpauth://totp/a',
  'otpauth://hotp/a?secret=GEZDGNBV&counter=1',
])('refuses %j', (text) => expect(parseTotp(text)).toBeNull());

it('reads damaged data as no code', () => {
  expect(codeAt('otpauth://nonsense', 0)).toBeNull();
});

it('finds every code of an item', () => {
  const custom = [
    { id: 'c', label: 'Admin', kind: 'totp', value: KEYS.SHA1 },
    { id: 'd', label: 'Text', kind: 'text', value: 'x' },
  ];
  const values = { title: 'T', totp: KEYS.SHA1, customFields: JSON.stringify(custom) };
  expect(seedsOf(fromValues('login', values)).map(({ label }) => label)).toEqual(['', 'Admin']);
});

it('makes seeds that the server accepts', () => {
  const { secret, uri } = loginSeed('me@example.com');
  expect(secret).toMatch(/^[A-Z2-7]{32}$/);
  expect(uri).toContain('issuer=MyCredVault');
  expect(codeAt(uri, 0)?.code).toMatch(/^\d{6}$/);
  expect(loginSeed('me@example.com').secret).not.toBe(secret);
});

it('groups digits', () => {
  expect([grouped('123456'), grouped('12345678')]).toEqual(['123 456', '1234 5678']);
});
