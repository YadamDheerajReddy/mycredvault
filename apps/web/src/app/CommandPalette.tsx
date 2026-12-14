import {
  History,
  Import,
  LockKeyhole,
  LogOut,
  type LucideIcon,
  Monitor,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  SunMoon,
  Timer,
  WandSparkles,
} from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useId, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { copyAndTell } from '../components/CopyButton.tsx';
import { Dialog } from '../components/Dialog.tsx';
import { INPUT, Keys } from '../components/ui.tsx';
import { lock, signOut } from '../features/auth/vault-session.ts';
import {
  ITEM_TYPES,
  mainSecret,
  nounOf,
  subtitle,
  usernameOf,
} from '../features/vault/item-types.ts';
import { Monogram } from '../features/vault/Monogram.tsx';
import { buildIndex } from '../features/vault/search.ts';
import { useVault, type VaultItem } from '../features/vault/store.ts';
import { setTheme, useTheme } from '../lib/theme.ts';

const MOST_ITEMS = 8;

type Action = { text: string; icon: LucideIcon; run: () => void };
type Option = { key: string; item?: VaultItem; action?: Action };

/** Ctrl+K: type a few letters, press Enter, and the password is on the clipboard. */
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const { items, folders, tamper } = useVault();
  const theme = useTheme((state) => state.theme);
  const navigate = useNavigate();
  const id = useId();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const live = useMemo(() => items.filter(({ item }) => item.trashedAt === undefined), [items]);
  const search = useMemo(() => buildIndex(live, folders), [live, folders]);

  const go = (path: string) => () => void navigate(path);
  const actions: Action[] = [
    { text: 'Generate a password', icon: WandSparkles, run: go('/app/generator') },
    { text: 'Open authenticator', icon: Timer, run: go('/app/authenticator') },
    { text: 'Open Security Score', icon: ShieldCheck, run: go('/app/security') },
    { text: 'Show my devices, Panic Lock', icon: Monitor, run: go('/app/security/sessions') },
    { text: 'Show activity', icon: History, run: go('/app/security/activity') },
    { text: 'Import or export', icon: Import, run: go('/app/settings/data') },
    { text: 'Lock vault', icon: LockKeyhole, run: () => lock('manual') },
    ...(tamper
      ? []
      : ITEM_TYPES.map((type) => ({
          text: `New ${nounOf(type)}`,
          icon: Plus,
          run: go(`/app/vault/new/${type}`),
        }))),
    { text: 'Open settings', icon: Settings, run: go('/app/settings') },
    {
      text: theme === 'light' ? 'Use the dark theme' : 'Use the light theme',
      icon: SunMoon,
      run: () => setTheme(theme === 'light' ? 'dark' : 'light'),
    },
    { text: 'Sign out', icon: LogOut, run: () => void signOut() },
  ];

  const typed = query.trim();
  const found = typed ? search(typed) : live.filter(({ item }) => item.favorite);
  const words = typed.toLowerCase().split(/\s+/);
  const options: Option[] = [
    ...found.slice(0, MOST_ITEMS).map((item) => ({ key: item.id, item })),
    ...actions
      .filter(({ text }) => words.every((word) => text.toLowerCase().includes(word)))
      .map((action, i) => ({ key: `action-${i}`, action })),
  ];
  const firstAction = options.findIndex(({ action }) => action);
  const current = options[Math.min(active, options.length - 1)];

  const choose = ({ item: entry, action }: Option, open = false) => {
    onClose();
    if (action) return action.run();
    if (!entry) return;
    const secret = mainSecret(entry.item);
    if (secret && !open) void copyAndTell(secret);
    else void navigate(`/app/vault/${entry.id}`);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const last = options.length - 1;
    const at = Math.min(active, last);
    if (event.key === 'ArrowDown') setActive(at >= last ? 0 : at + 1);
    else if (event.key === 'ArrowUp') setActive(at <= 0 ? last : at - 1);
    else if (event.key === 'Enter' && current) choose(current, event.shiftKey);
    else if (event.key === 'Tab' && !event.shiftKey && current?.item) {
      const username = usernameOf(current.item.item);
      if (!username) return;
      void copyAndTell(username);
    } else return;
    event.preventDefault();
  };

  return (
    <Dialog title="Search and commands" wide onClose={onClose}>
      <div className="relative">
        <Search
          aria-hidden="true"
          size={18}
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-fg-secondary"
        />
        <input
          role="combobox"
          aria-label="Search items and commands"
          aria-expanded={options.length > 0}
          aria-controls={`${id}-list`}
          aria-activedescendant={current && `${id}-${current.key}`}
          placeholder="Search your vault, or type a command"
          autoComplete="off"
          spellCheck={false}
          autoFocus
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          className={`${INPUT} pl-10`}
        />
      </div>
      <ul
        id={`${id}-list`}
        role="listbox"
        aria-label="Results"
        className="-mx-2 max-h-[50dvh] overflow-y-auto"
      >
        {options.map((option, i) => (
          <li
            key={option.key}
            id={`${id}-${option.key}`}
            role="option"
            aria-selected={option === current}
            ref={(element) => {
              if (option === current) element?.scrollIntoView({ block: 'nearest' });
            }}
            onPointerMove={() => setActive(i)}
            onClick={(event) => choose(option, event.shiftKey)}
            className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-lg px-2 aria-selected:bg-accent/12 ${i === firstAction && i > 0 ? 'mt-2' : ''}`}
          >
            {option.item && <ItemOption {...option.item} />}
            {option.action && (
              <>
                <option.action.icon
                  aria-hidden="true"
                  size={18}
                  className="mx-2 shrink-0 text-fg-secondary"
                />
                {option.action.text}
              </>
            )}
          </li>
        ))}
      </ul>
      {options.length === 0 && (
        <p role="status" className="text-fg-secondary">
          Nothing found.
        </p>
      )}
      <p className="small flex flex-wrap gap-x-4 gap-y-1 text-fg-secondary max-md:hidden">
        <Hint keys="Enter">copy the password, or run</Hint>
        <Hint keys="Shift Enter">open</Hint>
        <Hint keys="Tab">copy the username</Hint>
      </p>
    </Dialog>
  );
}

function ItemOption({ item }: VaultItem) {
  return (
    <>
      <Monogram item={item} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{item.title}</span>
        <span className="small block truncate text-fg-secondary">{subtitle(item)}</span>
      </span>
    </>
  );
}

const Hint = ({ keys, children }: { keys: string; children: ReactNode }) => (
  <span>
    <Keys keys={keys} /> {children}
  </span>
);
