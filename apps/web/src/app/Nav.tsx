import {
  Ellipsis,
  Layers,
  LockKeyhole,
  type LucideIcon,
  Settings,
  ShieldCheck,
  Star,
  Timer,
  WandSparkles,
} from 'lucide-react';
import { Link, useLocation } from 'react-router';
import { IconButton } from '../components/ui.tsx';
import { lock } from '../features/auth/vault-session.ts';

type Entry = { to: string; text: string; icon: LucideIcon };
const VAULT: Entry = { to: '/app/vault', text: 'Vault', icon: Layers };
const FAVOURITES: Entry = { to: '/app/vault?filter=favorites', text: 'Favourites', icon: Star };
const TOOLS: Entry[] = [
  { to: '/app/authenticator', text: 'Codes', icon: Timer },
  { to: '/app/generator', text: 'Generator', icon: WandSparkles },
  { to: '/app/security', text: 'Security', icon: ShieldCheck },
];
const SETTINGS: Entry = { to: '/app/settings', text: 'Settings', icon: Settings };

/** 768 to 1279 px: icons only. Folders and tags are behind the "More" button. */
export function Rail({ onMenu }: { onMenu: () => void }) {
  const { pathname, search } = useLocation();
  const favourites = search === '?filter=favorites';
  const isCurrent = (to: string) =>
    to.startsWith('/app/vault')
      ? pathname.startsWith('/app/vault') && favourites === to.includes('?')
      : pathname.startsWith(to);
  return (
    <nav aria-label="Main" className="flex min-h-full flex-col items-center gap-1 py-3">
      <img src="/favicon.svg" alt="" width={28} height={28} className="mt-1 mb-3" />
      {[VAULT, FAVOURITES, ...TOOLS, SETTINGS].map(({ to, text, icon: Icon }) => (
        <Link
          key={to}
          to={to}
          aria-label={text}
          title={text}
          aria-current={isCurrent(to) ? 'page' : undefined}
          className="flex size-11 items-center justify-center rounded-lg text-fg-secondary hover:text-fg aria-[current]:bg-accent/12 aria-[current]:text-accent"
        >
          <Icon aria-hidden="true" size={20} strokeWidth={1.75} />
        </Link>
      ))}
      <IconButton label="More" onClick={onMenu}>
        <Ellipsis aria-hidden="true" size={20} />
      </IconButton>
      <IconButton label="Lock" title="Lock (L)" className="mt-auto" onClick={() => lock('manual')}>
        <LockKeyhole aria-hidden="true" size={20} />
      </IconButton>
    </nav>
  );
}

const TAB =
  'flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium text-fg-secondary aria-[current]:text-accent';

/** Below 768 px. */
export function TabBar({ onMenu }: { onMenu: () => void }) {
  const { pathname } = useLocation();
  return (
    <nav
      aria-label="Main"
      className="flex border-t border-line bg-raised pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {[VAULT, ...TOOLS].map(({ to, text, icon: Icon }) => (
        <Link
          key={to}
          to={to}
          aria-current={pathname.startsWith(to) ? 'page' : undefined}
          className={TAB}
        >
          <Icon aria-hidden="true" size={20} strokeWidth={1.75} /> {text}
        </Link>
      ))}
      <button type="button" onClick={onMenu} className={TAB}>
        <Ellipsis aria-hidden="true" size={20} /> More
      </button>
    </nav>
  );
}

/** 600 ms after an unlock: the keyhole turns and a ring opens. Never in the way of a click. */
export function UnlockMoment() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-40 hidden items-center justify-center bg-base/80 motion-safe:flex motion-safe:animate-unlock"
    >
      <span className="absolute size-24 animate-unlock-ring rounded-full border-2 border-accent" />
      <img src="/favicon.svg" alt="" width={64} height={64} className="animate-unlock-key" />
    </div>
  );
}
