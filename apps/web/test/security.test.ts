import type { Item } from '@mcv/shared/vault';
import { describe, expect, it } from 'vitest';
import {
  assess,
  type Check,
  fixNext,
  gradeOf,
  type Health,
  scoreOf,
} from '../src/features/security/health.ts';
import { expiresOn, expiryOf } from '../src/features/vault/expiry.ts';
import {
  crackTime,
  forgetGenerated,
  keep,
  levelOf,
  make,
  SETS,
  useGenerator,
} from '../src/features/generator/options.ts';
import { networkOf } from '../src/features/vault/item-types.ts';
import { inCollection } from '../src/features/vault/search.ts';
import { ago } from '../src/lib/time.ts';

const DAY = 24 * 60 * 60_000;
const NOW = Date.UTC(2026, 11, 14);
const base = {
  schema: 1 as const,
  title: 'T',
  tags: [],
  favorite: false,
  archived: false,
  customFields: [],
  attachments: [],
  createdAt: NOW,
  updatedAt: NOW,
};
const login = (id: string, password?: string, more: object = {}) => ({
  id,
  revision: 1,
  item: { ...base, type: 'login', urls: [], password, ...more } as Item,
});

const OK = { onlyPasskey: false, noBackup: false };
const ONE_KEY = { onlyPasskey: true, noBackup: false };

describe('password health', () => {
  const items = [
    login('a', 'same'),
    login('b', 'same'),
    login('c', 'weak'),
    login('d', 'leaked', { passwordUpdatedAt: NOW - 366 * DAY }),
    login('e', 'fine', { passwordUpdatedAt: NOW - 364 * DAY }),
    login('trashed', 'same', { trashedAt: NOW }),
    login('archived', 'weak', { archived: true }),
    login('empty'),
  ];
  const checks = new Map<string, Check>([
    ['same', { score: 4, breached: false }],
    ['weak', { score: 2 }],
    ['leaked', { score: 3, breached: true }],
    ['fine', { score: 3 }],
  ]);
  const health = assess(items, checks, NOW);

  it('finds each problem', () => {
    expect(health).toEqual({
      breached: new Set(['d']),
      reused: new Set(['a', 'b']),
      weak: new Set(['c']),
      old: new Set(['d']),
    });
  });

  it('does not call a password weak before it was rated', () => {
    expect(assess(items, new Map(), NOW).weak.size).toBe(0);
  });

  it('turns them into a score', () => {
    expect(scoreOf(health, OK)).toBe(100 - 8 - 2 * 3 - 4 - 1);
    expect(scoreOf(health, ONE_KEY)).toBe(76);
    expect(scoreOf(health, { onlyPasskey: true, noBackup: true })).toBe(66);
    const many: Health = {
      ...health,
      weak: new Set(Array.from({ length: 99 }, (_, i) => String(i))),
    };
    expect(scoreOf(many, OK)).toBe(100 - 8 - 6 - 40 - 1);
    expect([90, 89, 75, 50, 49].map(gradeOf)) //
      .toEqual(['Excellent', 'Good', 'Good', 'Fair', 'At risk']);
  });

  it('suggests what helps most', () => {
    expect(fixNext(health, ONE_KEY)).toEqual({ problem: 'breached', points: 8 });
    const none = new Set<string>();
    const clean: Health = { breached: none, reused: none, weak: none, old: none };
    expect(fixNext(clean, ONE_KEY)).toEqual({ problem: 'passkey', points: 5 });
    const both = { onlyPasskey: true, noBackup: true };
    expect(fixNext(clean, both)).toEqual({ problem: 'backup', points: 10 });
    expect(fixNext(clean, OK)).toBeNull();
    // Nothing to gain at 0 points, but still something to fix.
    const all = new Set(Array.from({ length: 99 }, (_, i) => String(i)));
    expect(fixNext({ breached: all, reused: all, weak: all, old: all }, OK)).not.toBeNull();
  });

  it('filters the list', () => {
    const shown = (filter: string) =>
      items
        .filter((entry) => inCollection(entry, new URLSearchParams({ filter }), health))
        .map(({ id }) => id);
    expect(shown('reused')).toEqual(['a', 'b']);
    expect(shown('weak')).toEqual(['c']);
    expect(shown('old')).toEqual(['d']);
  });
});

describe('expiry', () => {
  const card = (expMonth: number, expYear: number) =>
    ({ ...base, type: 'card', holder: '', number: '4111111111111111', expMonth, expYear }) as Item;

  it('is the last day of the month for a card', () => {
    expect(expiresOn(card(2, 2028))).toBe('2028-02-29');
    expect(expiresOn(login('a').item)).toBeUndefined();
  });
  it('warns 60 days ahead', () => {
    const now = new Date(2026, 11, 14);
    expect(expiryOf(card(11, 2026), now)).toBe('Expired');
    expect(expiryOf(card(12, 2026), now)).toBe('Expires soon');
    expect(expiryOf(card(6, 2027), now)).toBeNull();
  });
});

describe('generator', () => {
  it('follows the options and reports the entropy', async () => {
    await make({ length: 40, sets: ['digits'], avoidLookalikes: false });
    expect(useGenerator.getState().value).toMatch(/^\d{40}$/);
    expect(useGenerator.getState().bits).toBeCloseTo(40 * Math.log2(10));
    await make({ mode: 'passphrase', words: 5, separator: '.', capitalize: true });
    expect(useGenerator.getState().value).toMatch(/^([A-Z][a-z-]+\.){4}[A-Z][a-z-]+$/);
    expect(Object.keys(SETS)).toHaveLength(4);
  });
  it('keeps the last 10 and forgets everything on lock', async () => {
    for (let i = 0; i < 12; i++) keep(`value ${i}`);
    keep('value 5');
    const { history } = useGenerator.getState();
    expect(history).toHaveLength(10);
    expect(history[0]).toBe('value 5');
    const late = make({ mode: 'passphrase' });
    forgetGenerated();
    await late;
    expect(useGenerator.getState()).toMatchObject({ value: '', history: [] });
  });
  it('describes the strength', () => {
    expect([20, 40, 55, 70, 100].map(levelOf)).toEqual([0, 1, 2, 3, 4]);
    expect(crackTime(20)).toBe('less than a minute');
    expect(crackTime(128)).toBe('millions of years');
  });
});

it('guesses the card network', () => {
  expect(
    ['4929381332664295', '5500000000000004', '378282246310005', '6521111111111117'].map(networkOf),
  ) //
    .toEqual(['Visa', 'Mastercard', 'American Express', 'RuPay']);
  expect(networkOf('9999999999999999')).toBe('Card');
});

it('says how long ago something was', () => {
  expect(ago(NOW - 5000, NOW)).toBe('now');
  expect(ago(NOW - 2 * DAY, NOW)).toBe('2d ago');
  expect(ago(NOW - 400 * DAY, NOW)).toBe('last yr.');
});
