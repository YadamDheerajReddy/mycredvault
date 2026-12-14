import type { ItemOf } from '@mcv/shared/vault';
import { networkOf } from './item-types.ts';

const LOOK = {
  Visa: 'from-blue-900 to-sky-800',
  Mastercard: 'from-zinc-900 to-orange-900',
  RuPay: 'from-emerald-950 to-orange-900',
  'American Express': 'from-cyan-950 to-teal-800',
  Card: 'from-slate-900 to-slate-700',
};

/** A picture of the card. Only the last four digits, like on a receipt. */
export function CardVisual({ card }: { card: ItemOf<'card'> }) {
  const network = networkOf(card.number);
  return (
    <div
      role="img"
      aria-label={`${network} ending in ${card.number.slice(-4)}`}
      className={`flex aspect-[1.586] w-full max-w-88 flex-col justify-between rounded-2xl bg-linear-135 p-5 text-white inset-shadow-[0_1px_0_rgb(255_255_255/0.2)] ${LOOK[network]}`}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="h-8 w-11 rounded-md bg-linear-135 from-amber-200 to-amber-500" />
        <span className="font-semibold">{network}</span>
      </div>
      <p className="font-mono text-lg tracking-wider">•••• •••• •••• {card.number.slice(-4)}</p>
      <div className="flex justify-between gap-4 text-sm">
        <span className="truncate uppercase">{card.holder}</span>
        <span className="font-mono">
          {String(card.expMonth).padStart(2, '0')}/{String(card.expYear).slice(-2)}
        </span>
      </div>
    </div>
  );
}
