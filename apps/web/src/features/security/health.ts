import { create } from 'zustand';
import { ApiFailure } from '../../lib/api.ts';
import { checkStrength, isBreached } from '../auth/strength.ts';
import { useVault, type VaultItem } from '../vault/store.ts';

/**
 * Password health (Doc 05 §6.3), worked out on this device while the vault is open.
 * Only the breach check talks to the server, and only when the owner starts it.
 */

export const PROBLEMS = ['breached', 'reused', 'weak', 'old'] as const;
export type Problem = (typeof PROBLEMS)[number];
/** Ids of the items with each problem. */
export type Health = Record<Problem, ReadonlySet<string>>;

const YEAR_MS = 365 * 24 * 60 * 60_000;
const WEAK_SCORE = 2;
/** Points lost per item, and at most per problem, so one bad habit cannot cost everything. */
const COST: Record<Problem, { each: number; most: number }> = {
  breached: { each: 8, most: 40 },
  weak: { each: 4, most: 40 },
  reused: { each: 3, most: 30 },
  old: { each: 1, most: 10 },
};

/** What is known about one password. `breached` is missing until it has been checked. */
export type Check = { score: number; breached?: boolean };

const loginsIn = (items: VaultItem[]) =>
  items.flatMap(({ id, item }) =>
    item.type === 'login' && item.password && item.trashedAt === undefined && !item.archived
      ? [{ id, password: item.password, changedAt: item.passwordUpdatedAt ?? item.createdAt }]
      : [],
  );

export function assess(
  items: VaultItem[],
  checks: ReadonlyMap<string, Check>,
  now: number,
): Health {
  const logins = loginsIn(items);
  const uses = new Map<string, number>();
  for (const { password } of logins) uses.set(password, (uses.get(password) ?? 0) + 1);
  const ids = (has: (login: (typeof logins)[number]) => boolean | undefined) =>
    new Set(logins.filter(has).map(({ id }) => id));
  return {
    breached: ids(({ password }) => checks.get(password)?.breached),
    reused: ids(({ password }) => (uses.get(password) ?? 0) > 1),
    weak: ids(({ password }) => (checks.get(password)?.score ?? 4) <= WEAK_SCORE),
    old: ids(({ changedAt }) => changedAt < now - YEAR_MS),
  };
}

const cost = (problem: Problem, count: number) =>
  Math.min(COST[problem].each * count, COST[problem].most);
/** What is missing in the account itself. */
export type Gaps = { onlyPasskey: boolean; noBackup: boolean };
const PASSKEY_COST = 5;
const BACKUP_COST = 10;

export function scoreOf(health: Health, { onlyPasskey, noBackup }: Gaps): number {
  const lost = PROBLEMS.reduce((sum, problem) => sum + cost(problem, health[problem].size), 0);
  const missing = (onlyPasskey ? PASSKEY_COST : 0) + (noBackup ? BACKUP_COST : 0);
  return Math.max(0, 100 - lost - missing);
}

export const gradeOf = (score: number) =>
  score >= 90 ? 'Excellent' : score >= 75 ? 'Good' : score >= 50 ? 'Fair' : 'At risk';

/** The one thing that would raise the score the most, or null if nothing is left to fix. */
export function fixNext(health: Health, gaps: Gaps) {
  const score = scoreOf(health, gaps);
  const options: { problem: Problem | 'passkey' | 'backup'; points: number }[] = PROBLEMS.map(
    (problem) => ({
      problem,
      points: scoreOf({ ...health, [problem]: new Set() }, gaps) - score,
    }),
  );
  const without = (gap: Partial<Gaps>) => scoreOf(health, { ...gaps, ...gap }) - score;
  if (gaps.noBackup) options.push({ problem: 'backup', points: without({ noBackup: false }) });
  if (gaps.onlyPasskey) {
    options.push({ problem: 'passkey', points: without({ onlyPasskey: false }) });
  }
  // At a score of 0 a single fix may gain nothing, but the list is still worth starting.
  const open = options.filter(({ problem, points }) =>
    problem === 'passkey' || problem === 'backup' ? points > 0 : health[problem].size > 0,
  );
  return open.reduce<(typeof open)[number] | null>(
    (best, each) => (!best || each.points > best.points ? each : best),
    null,
  );
}

// ---- While the vault is open -----------------------------------------------

type State = {
  health: Health;
  /** 0 to 4 for each login. Missing until it has been worked out. */
  scores: ReadonlyMap<string, number>;
  /** False until every password has a strength. */
  ready: boolean;
  /** Passwords that were not compared with known breaches yet. */
  unchecked: number;
  checking: boolean;
};
const none: ReadonlySet<string> = new Set();
const EMPTY: State = {
  health: { breached: none, reused: none, weak: none, old: none },
  scores: new Map(),
  ready: false,
  unchecked: 0,
  checking: false,
};
export const useHealth = create<State>(() => EMPTY);

let checks = new Map<string, Check>();

function publish(): void {
  const { items, ready } = useVault.getState();
  const logins = loginsIn(items);
  const known = logins.flatMap(({ id, password }) => {
    const check = checks.get(password);
    return check ? [[id, check.score] as const] : [];
  });
  useHealth.setState({
    health: assess(items, checks, Date.now()),
    scores: new Map(known),
    ready: ready && known.length === logins.length,
    unchecked: new Set(
      logins.map(({ password }) => password).filter((each) => checks.get(each)?.breached == null),
    ).size,
  });
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Rates new passwords one at a time, so the page stays responsive. */
async function rate(): Promise<void> {
  const mine = checks;
  for (const { password } of loginsIn(useVault.getState().items)) {
    if (mine.has(password)) continue;
    const { score } = await checkStrength(password, '');
    mine.set(password, { score, ...mine.get(password) });
    await pause();
    if (checks !== mine) return; // locked in the meantime
  }
  publish();
}

/** Follows the vault until the returned function is called, then forgets everything. */
export function watchHealth(): () => void {
  const update = () => {
    publish();
    void rate().catch(() => undefined); // offline: the word lists load next time
  };
  update();
  const stop = useVault.subscribe((state, before) => {
    if (state.items !== before.items || state.ready !== before.ready) update();
  });
  return () => {
    stop();
    checks = new Map();
    useHealth.setState(EMPTY, true);
  };
}

const AT_ONCE = 4;

/** Compares every password not checked since the unlock with Have I Been Pwned. */
export async function checkBreaches(): Promise<void> {
  if (useHealth.getState().checking) return;
  const mine = checks;
  const passwords = loginsIn(useVault.getState().items).map(({ password }) => password);
  const open = [...new Set(passwords)].filter((each) => mine.get(each)?.breached === undefined);
  let failed = false;
  const work = async () => {
    for (let password = open.pop(); password && !failed; password = open.pop()) {
      const breached = await isBreached(password);
      if (checks !== mine) return;
      if (breached === null) failed = true;
      else {
        const { score } = mine.get(password) ?? (await checkStrength(password, ''));
        mine.set(password, { score, breached });
        publish();
      }
    }
  };
  useHealth.setState({ checking: true });
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  if (checks !== mine) return;
  useHealth.setState({ checking: false });
  if (failed) {
    throw new ApiFailure('INTERNAL', 'The breach check stopped early. Try again in a minute.');
  }
}
