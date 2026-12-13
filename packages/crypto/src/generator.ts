import { CryptoError } from './errors.ts';

const SETS = {
  lower: 'abcdefghijklmnopqrstuvwxyz',
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{};:,.?/',
} as const;

export type CharacterSet = keyof typeof SETS;

export type PasswordOptions = {
  /** 8 to 128 */
  length: number;
  sets: readonly CharacterSet[];
  /** Leaves out I, l, 1, O, 0 and o. */
  avoidLookalikes?: boolean;
};

export type PassphraseOptions = {
  /** 4 to 12 */
  words: number;
  separator?: string;
  capitalize?: boolean;
  /** Adds one random digit to the end of one random word. */
  includeNumber?: boolean;
};

const RANGE = 2 ** 32;
const MAX_BATCH = 16_384; // getRandomValues allows 65,536 bytes per call

/**
 * Unbiased integers in [0, bound). Values from the incomplete last block of the
 * 32-bit range are thrown away; a plain modulo would favour small numbers.
 */
export function randomInts(count: number, bound: number): number[] {
  if (!Number.isInteger(bound) || bound < 1 || bound > RANGE) {
    throw new CryptoError('BAD_FORMAT', 'Invalid bound.');
  }
  const limit = RANGE - (RANGE % bound);
  const out: number[] = [];
  while (out.length < count) {
    const batch = new Uint32Array(Math.min(count - out.length, MAX_BATCH));
    for (const value of crypto.getRandomValues(batch)) {
      if (value < limit) out.push(value % bound);
    }
  }
  return out;
}

const randomInt = (bound: number) => randomInts(1, bound)[0] as number;

function selectSets({ length, sets, avoidLookalikes }: PasswordOptions): string[] {
  if (!Number.isInteger(length) || length < 8 || length > 128) {
    throw new CryptoError('BAD_FORMAT', 'Password length must be 8 to 128.');
  }
  if (sets.length === 0) throw new CryptoError('BAD_FORMAT', 'Choose at least one character set.');
  return [...new Set(sets)].map((name) =>
    avoidLookalikes ? SETS[name].replace(/[Il1O0o]/g, '') : SETS[name],
  );
}

/** Every password that has a character from each chosen set is equally likely. */
export function generatePassword(options: PasswordOptions): string {
  const sets = selectSets(options);
  const pool = sets.join('');
  for (;;) {
    const chars = randomInts(options.length, pool.length).map((i) => pool.charAt(i));
    // Retrying the whole password keeps the result uniform; patching one in would not.
    if (sets.every((set) => chars.some((char) => set.includes(char)))) return chars.join('');
  }
}

/** Exact entropy in bits: log2 of the number of passwords that can come out. */
export function passwordEntropy(options: PasswordOptions): number {
  const sets = selectSets(options);
  const pool = sets.join('').length;
  // Inclusion-exclusion over the sets that could be missing.
  let share = 0;
  for (let missing = 0; missing < 1 << sets.length; missing++) {
    const gone = sets.filter((_, i) => missing & (1 << i));
    const left = pool - gone.join('').length;
    share += (gone.length % 2 ? -1 : 1) * (left / pool) ** options.length;
  }
  return options.length * Math.log2(pool) + Math.log2(share);
}

function assertPassphrase({ words }: PassphraseOptions, wordlist: readonly string[]) {
  if (!Number.isInteger(words) || words < 4 || words > 12) {
    throw new CryptoError('BAD_FORMAT', 'A passphrase needs 4 to 12 words.');
  }
  if (wordlist.length < 2) throw new CryptoError('BAD_FORMAT', 'The word list is empty.');
}

/** Pass EFF_WORDS from `@mcv/crypto/wordlist`. It is separate so it loads on demand. */
export function generatePassphrase(
  options: PassphraseOptions,
  wordlist: readonly string[],
): string {
  assertPassphrase(options, wordlist);
  const { words, separator = '-', capitalize, includeNumber } = options;
  const picked = randomInts(words, wordlist.length).map((i) => {
    const word = wordlist[i] as string;
    return capitalize ? word.charAt(0).toUpperCase() + word.slice(1) : word;
  });
  if (includeNumber) picked[randomInt(words)] += String(randomInt(10));
  return picked.join(separator);
}

/** Entropy in bits, assuming the attacker knows the word list and the options. */
export function passphraseEntropy(options: PassphraseOptions, wordlist: readonly string[]): number {
  assertPassphrase(options, wordlist);
  const number = options.includeNumber ? Math.log2(options.words * 10) : 0;
  return options.words * Math.log2(wordlist.length) + number;
}
