import { request } from '../../lib/api.ts';

export const MIN_LENGTH = 12;
export const MIN_SCORE = 3;

export type Strength = {
  score: 0 | 1 | 2 | 3 | 4;
  /** How long a fast offline attack would need, e.g. "3 years". */
  crackTime: string;
};

const loadChecker = async () => {
  const [{ ZxcvbnFactory }, common, en] = await Promise.all([
    import('@zxcvbn-ts/core'),
    import('@zxcvbn-ts/language-common'),
    import('@zxcvbn-ts/language-en'),
  ]);
  return new ZxcvbnFactory({
    graphs: common.adjacencyGraphs,
    dictionary: { ...common.dictionary, ...en.dictionary },
    translations: en.translations,
  });
};
let checker: ReturnType<typeof loadChecker> | undefined;

/** Realistic strength, worked out on this device. The word lists load on first use. */
export async function checkStrength(password: string, email: string): Promise<Strength> {
  checker ??= loadChecker();
  checker.catch(() => (checker = undefined)); // offline: try again next time
  const { score, crackTimes } = (await checker).check(password, [email, 'mycredvault']);
  return { score, crackTime: crackTimes.offlineSlowHashingXPerSecond.display };
}

/**
 * Looks the password up in Have I Been Pwned. Only the first 5 characters of its
 * SHA-1 leave the device. Returns null if the service could not be reached.
 */
export async function isBreached(password: string): Promise<boolean | null> {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(password));
  const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  try {
    const res = await request(`/tools/pwned/${hash.slice(0, 5)}`);
    if (!res.ok) return null;
    const suffix = hash.slice(5);
    // Padding rows have a count of 0.
    return (await res.text())
      .split(/\r?\n/)
      .some((line) => line.startsWith(`${suffix}:`) && !line.endsWith(':0'));
  } catch {
    return null;
  }
}

export async function suggestPassphrase(): Promise<string> {
  const [{ generatePassphrase }, { EFF_WORDS }] = await Promise.all([
    import('@mcv/crypto'),
    import('@mcv/crypto/wordlist'),
  ]);
  return generatePassphrase({ words: 6 }, EFF_WORDS);
}
