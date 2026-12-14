import { KeyRound, MousePointerClick, Plus, ShieldAlert, WifiOff, X } from 'lucide-react';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import { Dialog } from '../components/Dialog.tsx';
import { Toaster } from '../components/toast.tsx';
import { Button, EmptyState, Keys } from '../components/ui.tsx';
import { loadAccount } from '../features/auth/account.ts';
import { loadPasskeys, useOnlyPasskey } from '../features/auth/passkeys.ts';
import { keepAlive, lock } from '../features/auth/vault-session.ts';
import { AuthenticatorPage } from '../features/authenticator/AuthenticatorPage.tsx';
import { GeneratorPage } from '../features/generator/GeneratorPage.tsx';
import { forgetGenerated } from '../features/generator/options.ts';
import { ActivityPage } from '../features/security/ActivityPage.tsx';
import { watchHealth } from '../features/security/health.ts';
import { SecurityPage } from '../features/security/SecurityPage.tsx';
import { SessionsPage } from '../features/security/SessionsPage.tsx';
import { AccountSettings } from '../features/settings/AccountSettings.tsx';
import { DataSettings, GeneralSettings } from '../features/settings/SettingsPage.tsx';
import { ITEM_TYPES, TYPES } from '../features/vault/item-types.ts';
import { ItemDetail } from '../features/vault/ItemDetail.tsx';
import { ItemEditor } from '../features/vault/ItemEditor.tsx';
import { ItemList } from '../features/vault/ItemList.tsx';
import { Sidebar } from '../features/vault/Sidebar.tsx';
import { sync, useVault } from '../features/vault/store.ts';
import { CommandPalette } from './CommandPalette.tsx';
import { Rail, TabBar, UnlockMoment } from './Nav.tsx';

/** Also how long a device that was signed out from another one can stay open. */
const SYNC_EVERY_MS = 20_000;
const ITEM_PATH = /^\/app\/vault\/[\da-f-]{36}$/;

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable]');

/**
 * Everything under /app (Doc 03 §4). From 1280 px: sidebar, list and detail. From
 * 768 px: icons, the list and a sheet over it. Below that: one pane at a time and tabs.
 */
export function VaultPage() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const searchBox = useRef<HTMLInputElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const wantsSearch = useRef(false);
  const [open, setOpen] = useState<'menu' | 'new' | 'palette' | null>(null);
  const inVault = pathname.startsWith('/app/vault');
  const atList = pathname === '/app/vault';
  const toList = `/app/vault${search}`;
  const readOnly = useVault((state) => state.tamper !== null);

  useEffect(() => {
    const refresh = async () => {
      if (document.hidden) return;
      await sync();
      // Perhaps the session was ended from another device. This signs out if so.
      if (useVault.getState().syncError) await keepAlive();
    };
    const timer = setInterval(() => void refresh(), SYNC_EVERY_MS);
    const onFocus = () => void refresh();
    addEventListener('focus', onFocus);
    return () => {
      clearInterval(timer);
      removeEventListener('focus', onFocus);
    };
  }, []);

  // This page goes away when the vault locks, and takes everything derived from it along.
  useEffect(() => {
    // Only for a banner and the score.
    void Promise.all([loadPasskeys(), loadAccount()]).catch(() => undefined);
    const stop = watchHealth();
    return () => {
      stop();
      forgetGenerated();
    };
  }, []);

  // Before the new page is painted, so a key pressed at once is not lost.
  useLayoutEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const busy = document.querySelector('dialog[open]') !== null;
      if ((event.ctrlKey || event.metaKey) && key === 'k') {
        event.preventDefault(); // the browser would open its own search
        if (!busy) setOpen('palette');
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return;
      if (key === 'l') return lock('manual');
      if (busy) return;
      if (key === 'n' && !readOnly) setOpen('new');
      else if (key === '/') {
        // From another page, the list has to appear first.
        wantsSearch.current = !inVault;
        if (inVault) searchBox.current?.focus();
        else void navigate('/app/vault');
      } else if (key === 'escape' && ITEM_PATH.test(pathname)) void navigate(toList);
      else if (key === 'e' && !readOnly && ITEM_PATH.test(pathname)) {
        void navigate(`${pathname}/edit${search}`);
      } else return;
      event.preventDefault();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [navigate, pathname, search, readOnly, inVault, toList]);

  useEffect(() => {
    pane.current?.scrollTo(0, 0);
    if (inVault && wantsSearch.current) searchBox.current?.focus();
    wantsSearch.current = false;
  }, [pathname, inVault]);

  return (
    <div className="flex h-dvh flex-col">
      <Banners />
      <div className="relative flex min-h-0 flex-1 overflow-clip">
        <div className="hidden w-62 shrink-0 overflow-y-auto border-r border-line bg-raised xl:block">
          <Sidebar />
        </div>
        <div className="hidden w-16 shrink-0 overflow-y-auto border-r border-line bg-raised md:block xl:hidden">
          <Rail onMenu={() => setOpen('menu')} />
        </div>
        <main className="contents">
          {/* Hidden, not removed, so the search and the scroll position are kept. */}
          <div
            className={`min-w-0 flex-1 overflow-y-auto border-line xl:w-95 xl:max-w-xl xl:min-w-80 xl:flex-none xl:resize-x xl:border-r ${inVault ? '' : 'hidden'} ${atList ? '' : 'max-md:hidden'}`}
          >
            <ItemList searchRef={searchBox} onNew={() => setOpen('new')} />
          </div>
          {inVault && !atList && (
            <Link
              to={toList}
              aria-hidden="true"
              tabIndex={-1}
              className="absolute inset-0 left-16 z-2 hidden bg-black/50 md:block xl:hidden"
            />
          )}
          <div
            ref={pane}
            id="detail"
            className={`min-w-0 flex-1 overflow-y-auto ${atList ? 'max-xl:hidden' : ''} ${inVault ? 'md:max-xl:absolute md:max-xl:z-3 md:max-xl:inset-y-0 md:max-xl:right-0 md:max-xl:w-130 md:max-xl:border-l md:max-xl:border-line md:max-xl:bg-base motion-safe:md:max-xl:animate-sheet' : ''}`}
          >
            {inVault && !atList && (
              <Link
                to={toList}
                className="mx-3 mt-3 inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-fg-secondary hover:text-fg xl:hidden"
              >
                <X aria-hidden="true" size={18} /> Back to the list
              </Link>
            )}
            <Routes>
              <Route path="vault" element={<NothingSelected />} />
              <Route path="vault/new/:type" element={<ItemEditor />} />
              <Route path="vault/:id" element={<ItemDetail />} />
              <Route path="vault/:id/edit" element={<ItemEditor />} />
              <Route path="generator" element={<GeneratorPage />} />
              <Route path="authenticator" element={<AuthenticatorPage />} />
              <Route path="security" element={<SecurityPage />} />
              <Route path="security/sessions" element={<SessionsPage />} />
              <Route path="security/activity" element={<ActivityPage />} />
              <Route path="settings" element={<GeneralSettings />} />
              <Route path="settings/account" element={<AccountSettings />} />
              <Route path="settings/data" element={<DataSettings />} />
              <Route path="*" element={<Navigate to="/app/vault" replace />} />
            </Routes>
          </div>
        </main>
        {atList && !readOnly && (
          <button
            type="button"
            aria-label="New item"
            onClick={() => setOpen('new')}
            className="absolute right-4 bottom-4 z-2 flex size-14 items-center justify-center rounded-full bg-linear-135 from-accent to-glow text-ink shadow-lg shadow-black/40 md:hidden"
          >
            <Plus aria-hidden="true" size={24} />
          </button>
        )}
      </div>
      <TabBar onMenu={() => setOpen('menu')} />
      {open === 'palette' && <CommandPalette onClose={() => setOpen(null)} />}
      {open === 'menu' && (
        <Dialog title="Menu" onClose={() => setOpen(null)}>
          <Sidebar onNavigate={() => setOpen(null)} />
          <Button variant="secondary" onClick={() => setOpen(null)}>
            Close
          </Button>
        </Dialog>
      )}
      {open === 'new' && (
        <Dialog title="What do you want to add?" onClose={() => setOpen(null)}>
          <ul className="grid grid-cols-2 gap-2">
            {ITEM_TYPES.map((type) => {
              const { label, icon: Icon } = TYPES[type];
              return (
                <li key={type}>
                  <Link
                    to={`/app/vault/new/${type}${inVault ? search : ''}`}
                    onClick={() => setOpen(null)}
                    className="flex min-h-14 items-center gap-3 rounded-lg border border-line px-4 font-medium hover:border-fg-muted"
                  >
                    <Icon aria-hidden="true" size={20} strokeWidth={1.75} className="text-accent" />{' '}
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
          <Button variant="secondary" onClick={() => setOpen(null)}>
            Cancel
          </Button>
        </Dialog>
      )}
      <Toaster />
      <UnlockMoment />
    </div>
  );
}

function NothingSelected() {
  return (
    <div className="bg-fortress flex h-full">
      <EmptyState icon={MousePointerClick} title="Choose an item to see its details">
        <p className="text-fg-secondary">
          Or press <Keys keys="Ctrl K" /> to search everything.
        </p>
      </EmptyState>
    </div>
  );
}

function Banners() {
  const { tamper, syncError } = useVault();
  const onlyPasskey = useOnlyPasskey();
  const { pathname } = useLocation();
  return (
    <>
      {tamper && (
        <Banner tone="danger" icon={<ShieldAlert aria-hidden="true" size={20} />}>
          <strong>Your vault failed its integrity check.</strong> The server’s copy is not what your
          devices last signed: something was removed, replaced or rolled back. Editing is off. Check
          important passwords before you rely on them.
        </Banner>
      )}
      {syncError && (
        <Banner tone="warn" icon={<WifiOff aria-hidden="true" size={20} />}>
          {syncError}{' '}
          <button type="button" className="font-semibold underline" onClick={() => void sync()}>
            Try again
          </button>
        </Banner>
      )}
      {onlyPasskey && pathname !== '/app/settings/account' && (
        <Banner tone="warn" icon={<KeyRound aria-hidden="true" size={20} />}>
          You have only one passkey. If you lose that device, you can’t sign in.{' '}
          <Link to="/app/settings/account" className="font-semibold underline">
            Add a second one
          </Link>
        </Banner>
      )}
    </>
  );
}

const TONE = { danger: 'border-danger bg-danger/20', warn: 'border-warn/50 bg-warn/10' };

function Banner(props: { tone: keyof typeof TONE; icon: ReactNode; children: ReactNode }) {
  return (
    <div
      role={props.tone === 'danger' ? 'alert' : 'status'}
      className={`flex items-start gap-3 border-b px-4 py-2.5 ${TONE[props.tone]}`}
    >
      <span className="mt-0.5 shrink-0">{props.icon}</span>
      <p className="text-pretty">{props.children}</p>
    </div>
  );
}
