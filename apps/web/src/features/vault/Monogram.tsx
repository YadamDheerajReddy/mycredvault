import type { Item } from '@mcv/shared/vault';
import { hostOf, TYPES } from './item-types.ts';

const COLORS = [
  'bg-accent/12 text-accent',
  'bg-info/12 text-info',
  'bg-violet/12 text-violet',
  'bg-warn/12 text-warn',
  'bg-danger/12 text-danger',
  'bg-glow/12 text-glow',
];

/** The same site always gets the same colour. Not a secret, so a simple hash will do. */
function colorOf(text: string): string | undefined {
  let hash = 0;
  for (const char of text) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return COLORS[hash % COLORS.length];
}

/**
 * The first letter of a login's title, or the icon of any other type. Website icons are
 * not fetched: that would tell someone which sites are in the vault.
 */
export function Monogram({ item, large = false }: { item: Item; large?: boolean }) {
  const { icon: Icon, tile } = TYPES[item.type];
  const color = item.type === 'login' ? colorOf(hostOf(item.urls[0] ?? '') || item.title) : tile;
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-lg font-semibold uppercase ${color} ${large ? 'size-12 text-lg' : 'size-9 text-sm'}`}
    >
      {item.type === 'login' ? (
        [...item.title][0]
      ) : (
        <Icon size={large ? 22 : 18} strokeWidth={1.75} />
      )}
    </span>
  );
}
