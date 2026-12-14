import {
  type CharacterSet,
  generatePassphrase,
  generatePassword,
  passphraseEntropy,
  passwordEntropy,
} from '@mcv/crypto';
import { create } from 'zustand';

/** The generator's settings and its last results. Memory only, forgotten on lock. */

export const SETS: Record<CharacterSet, string> = {
  lower: 'Small letters (a–z)',
  upper: 'Capital letters (A–Z)',
  digits: 'Numbers (0–9)',
  symbols: 'Symbols (!@#…)',
};
export const SEPARATORS = { '-': 'Hyphen', '.': 'Full stop', _: 'Underscore', ' ': 'Space' };

export type Options = {
  mode: 'password' | 'passphrase';
  length: number;
  sets: CharacterSet[];
  avoidLookalikes: boolean;
  words: number;
  separator: string;
  capitalize: boolean;
  includeNumber: boolean;
};
type State = { options: Options; value: string; bits: number; history: string[] };

const START: State = {
  options: {
    mode: 'password',
    length: 20,
    sets: ['lower', 'upper', 'digits', 'symbols'],
    avoidLookalikes: true,
    words: 6,
    separator: '-',
    capitalize: false,
    includeNumber: false,
  },
  value: '',
  bits: 0,
  history: [],
};
export const useGenerator = create<State>(() => START);
export const forgetGenerated = () => useGenerator.setState(START, true);

const KEEP = 10;
/** Newest first. */
export const keep = (value: string) =>
  useGenerator.setState(({ history }) => ({
    history: [value, ...history.filter((each) => each !== value)].slice(0, KEEP),
  }));

/** Makes a new value, after changing some options if given. */
export async function make(change: Partial<Options> = {}): Promise<void> {
  const options = { ...useGenerator.getState().options, ...change };
  useGenerator.setState({ options });
  if (options.mode === 'password') {
    useGenerator.setState({ value: generatePassword(options), bits: passwordEntropy(options) });
    return;
  }
  const { EFF_WORDS } = await import('@mcv/crypto/wordlist');
  if (useGenerator.getState().options !== options) return; // changed or locked since
  useGenerator.setState({
    value: generatePassphrase(options, EFF_WORDS),
    bits: passphraseEntropy(options, EFF_WORDS),
  });
}

const GUESSES_PER_SECOND = 1e10;
const YEAR = 365 * 24 * 3600;

/** How long it would take to guess, on average, at ten billion tries a second. */
export function crackTime(bits: number): string {
  const seconds = 2 ** (bits - 1) / GUESSES_PER_SECOND;
  if (seconds < 60) return 'less than a minute';
  if (seconds < 3600) return 'minutes';
  if (seconds < 24 * 3600) return 'hours';
  if (seconds < YEAR) return 'days to months';
  if (seconds < 100 * YEAR) return 'years';
  if (seconds < 1e6 * YEAR) return 'centuries';
  return 'millions of years';
}
/** The segments of the strength meter, 0 to 4. */
export const levelOf = (bits: number) => [36, 50, 64, 80].filter((least) => bits >= least).length;
