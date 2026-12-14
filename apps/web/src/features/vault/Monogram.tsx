import type { Item } from '@mcv/shared/vault';
import { TYPES } from './item-types.ts';

/** The first letter of the title, or the icon of the item's type for anything but logins. */
export function Monogram({ item, large = false }: { item: Item; large?: boolean }) {
  const { icon: Icon } = TYPES[item.type];
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-lg bg-accent/12 font-semibold text-accent uppercase ${large ? 'size-12 text-lg' : 'size-9 text-sm'}`}
    >
      {item.type === 'login' ? [...item.title][0] : <Icon size={large ? 22 : 18} />}
    </span>
  );
}
