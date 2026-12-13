import { afterEach, expect, test, vi } from 'vitest';
import {
  generatePassphrase,
  generatePassword,
  passphraseEntropy,
  type PasswordOptions,
  passwordEntropy,
  randomInts,
} from '../src/index.ts';
import { EFF_WORDS } from '../src/wordlist.ts';
import { withCode } from './helpers.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

const all: PasswordOptions = { length: 20, sets: ['lower', 'upper', 'digits', 'symbols'] };

/**
 * Chi-square as a z-score (Wilson-Hilferty). A fair generator goes past 5 less
 * than once in three million runs.
 */
function unevenness(counts: number[]): number {
  const expected = counts.reduce((a, b) => a + b, 0) / counts.length;
  const chi2 = counts.reduce((sum, n) => sum + (n - expected) ** 2 / expected, 0);
  const df = counts.length - 1;
  return (Math.cbrt(chi2 / df) - (1 - 2 / (9 * df))) / Math.sqrt(2 / (9 * df));
}

function tally(values: Iterable<number>, size: number): number[] {
  const counts = new Array<number>(size).fill(0);
  for (const value of values) counts[value] = (counts[value] as number) + 1;
  return counts;
}

test.each([2, 10, 62, 86, 7776])('1M values below %i are evenly spread', (bound) => {
  expect(unevenness(tally(randomInts(1_000_000, bound), bound))).toBeLessThan(5);
});

test('1M password characters are evenly spread', () => {
  // One set, so the "at least one of each" rule does not affect the result.
  const letters = 'abcdefghijklmnopqrstuvwxyz';
  let text = '';
  while (text.length < 1_000_000) text += generatePassword({ length: 128, sets: ['lower'] });
  const values = Array.from(text, (char) => letters.indexOf(char));
  expect(unevenness(tally(values, 26))).toBeLessThan(5);
});

test('the spread check does catch a biased generator', () => {
  const biased = Array.from(crypto.getRandomValues(new Uint8Array(60_000)), (v) => v % 62);
  expect(unevenness(tally(biased, 62))).toBeGreaterThan(5);
});

test('throws away values that would cause bias', () => {
  const values = [2 ** 32 - 1, 4_294_967_290, 4_294_967_289, 12];
  vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
    return (array as Uint32Array).map(() => values.shift() as number);
  });
  // 4,294,967,290 is the largest multiple of 10 in range, so values from there up are dropped.
  expect(randomInts(2, 10)).toEqual([9, 2]);
});

test.each([0, -1, 1.5, 2 ** 32 + 1])('rejects the bound %d', (bound) => {
  expect(() => randomInts(1, bound)).toThrow(withCode('BAD_FORMAT'));
});

test('passwords have the right length and a character from every set', () => {
  for (const length of [8, 20, 128]) {
    for (let i = 0; i < 200; i++) {
      const password = generatePassword({ ...all, length });
      expect(password).toHaveLength(length);
      for (const set of [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/]) expect(password).toMatch(set);
    }
  }
  expect(generatePassword({ length: 30, sets: ['digits', 'digits'] })).toMatch(/^\d{30}$/);
});

test('can leave out look-alike characters', () => {
  for (let i = 0; i < 300; i++) {
    expect(generatePassword({ ...all, length: 64, avoidLookalikes: true })).not.toMatch(/[Il1O0o]/);
  }
});

test('rejects bad password options', () => {
  for (const length of [7, 129, 8.5]) {
    expect(() => generatePassword({ ...all, length })).toThrow(withCode('BAD_FORMAT'));
  }
  expect(() => generatePassword({ length: 20, sets: [] })).toThrow(withCode('BAD_FORMAT'));
});

test('password entropy is exact', () => {
  expect(passwordEntropy({ length: 10, sets: ['digits'] })).toBeCloseTo(10 * Math.log2(10), 10);
  // 8 characters from letters and digits: 36^8 minus all-letters minus all-digits.
  expect(passwordEntropy({ length: 8, sets: ['lower', 'digits'] })).toBeCloseTo(
    Math.log2(36 ** 8 - 26 ** 8 - 10 ** 8),
    10,
  );
  expect(passwordEntropy(all)).toBeGreaterThan(125);
});

test('the bundled list is the complete EFF long list', () => {
  expect(EFF_WORDS).toHaveLength(7776);
  expect(new Set(EFF_WORDS).size).toBe(7776);
  expect([EFF_WORDS[0], EFF_WORDS.at(-1)]).toEqual(['abacus', 'zoom']);
  expect(EFF_WORDS.every((word) => /^[a-z-]{3,9}$/.test(word))).toBe(true);
});

test('passphrases follow the options', () => {
  const words = generatePassphrase({ words: 6, separator: ' ' }, EFF_WORDS).split(' ');
  expect(words).toHaveLength(6);
  expect(words.every((word) => EFF_WORDS.includes(word))).toBe(true);
  expect(generatePassphrase({ words: 4 }, ['x', 'x'])).toBe('x-x-x-x');
  expect(generatePassphrase({ words: 4, capitalize: true }, ['ab', 'ab'])).toBe('Ab-Ab-Ab-Ab');
  expect(
    generatePassphrase({ words: 5, includeNumber: true }, ['a', 'b']).match(/\d/g),
  ).toHaveLength(1);
});

test('passphrase entropy and limits', () => {
  expect(passphraseEntropy({ words: 6 }, EFF_WORDS)).toBeCloseTo(77.55, 2);
  expect(passphraseEntropy({ words: 6, includeNumber: true }, EFF_WORDS)).toBeCloseTo(83.45, 1);
  for (const words of [3, 13, 4.5]) {
    expect(() => generatePassphrase({ words }, EFF_WORDS)).toThrow(withCode('BAD_FORMAT'));
  }
  expect(() => generatePassphrase({ words: 6 }, [])).toThrow(withCode('BAD_FORMAT'));
});
