import { beforeAll, expect, test } from 'vitest';
import {
  formatRecoveryKey,
  generateRecoveryKey,
  parseRecoveryKey,
  ready,
  recoveryKeyGroups,
} from '../src/index.ts';
import { testKey, withCode } from './helpers.ts';

beforeAll(ready);

test('500 random keys survive formatting and parsing', () => {
  for (let i = 0; i < 500; i++) {
    const key = generateRecoveryKey();
    const text = formatRecoveryKey(key);
    expect(text).toMatch(/^([0-9A-HJKMNP-TV-Z]{4} ){12}[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(parseRecoveryKey(text)).toEqual(key);
  }
  expect(generateRecoveryKey()).not.toEqual(generateRecoveryKey());
});

test('the format never changes: printed keys must work for years', () => {
  const key = Uint8Array.from({ length: 32 }, (_, i) => i * 8);
  expect(formatRecoveryKey(key)).toMatchInlineSnapshot(
    `"0041 0610 50R3 GG28 A1C6 0T3G F208 H44R M2MB 1E60 S38D HR78 Y3W5"`,
  );
  expect(recoveryKeyGroups(key)).toHaveLength(13);
});

test('tolerates case, spaces, dashes and look-alike letters', () => {
  const key = Uint8Array.from({ length: 32 }, (_, i) => (i % 2 ? 0 : 0x08));
  const text = formatRecoveryKey(key);
  expect(text).toMatch(/0.*1|1.*0/);
  const variants = [
    text.toLowerCase(),
    text.replaceAll(' ', ''),
    text.replaceAll(' ', '-'),
    text.replaceAll(' ', ' – '),
    `\n ${text}\t`,
    text.replaceAll('0', 'o').replaceAll('1', 'l'),
    text.replaceAll('0', 'O').replaceAll('1', 'I'),
  ];
  for (const variant of variants) expect(parseRecoveryKey(variant)).toEqual(key);
});

test('rejects the wrong length or characters', () => {
  const text = formatRecoveryKey(testKey(1));
  for (const bad of ['', text.slice(0, -1), `${text}0`, `U${text.slice(1)}`, `é${text.slice(1)}`]) {
    expect(() => parseRecoveryKey(bad)).toThrow(withCode('BAD_FORMAT'));
  }
  expect(() => formatRecoveryKey(testKey(1, 31))).toThrow(withCode('BAD_FORMAT'));
});

test('the checksum catches about 15 of 16 typos', () => {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  let tried = 0;
  let caught = 0;
  for (let round = 0; round < 10; round++) {
    const text = recoveryKeyGroups(generateRecoveryKey()).join('');
    for (let i = 0; i < text.length; i++) {
      for (const char of alphabet) {
        if (char === text[i]) continue;
        tried++;
        try {
          parseRecoveryKey(text.slice(0, i) + char + text.slice(i + 1));
        } catch (error) {
          expect(error).toEqual(withCode('BAD_CHECKSUM'));
          caught++;
        }
      }
    }
  }
  expect(caught / tried).toBeGreaterThan(0.92);
  expect(caught / tried).toBeLessThan(0.96);
});
