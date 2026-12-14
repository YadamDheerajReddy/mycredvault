import type { Item } from '@mcv/shared/vault';

const SOON_DAYS = 60;

/** The last day a card or document is valid, as YYYY-MM-DD. */
export function expiresOn(item: Item): string | undefined {
  if (item.type === 'identity' || item.type === 'apikey') return item.expiresOn;
  if (item.type !== 'card') return undefined;
  // Day 0 of the next month is the last day of this one.
  const last = new Date(Date.UTC(item.expYear, item.expMonth, 0));
  return last.toISOString().slice(0, 10);
}

export function expiryOf(item: Item, now = new Date()): 'Expired' | 'Expires soon' | null {
  const end = expiresOn(item);
  if (!end) return null;
  const days = (Date.parse(`${end}T23:59:59`) - now.getTime()) / 86_400_000;
  return days < 0 ? 'Expired' : days < SOON_DAYS ? 'Expires soon' : null;
}
