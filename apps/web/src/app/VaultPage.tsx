import { KeyRound, ShieldAlert, WifiOff } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import { Dialog } from '../components/Dialog.tsx';
import { Toaster } from '../components/toast.tsx';
import { Button } from '../components/ui.tsx';
import { listPasskeys, lock } from '../features/auth/vault-session.ts';
import { SettingsPage } from '../features/settings/SettingsPage.tsx';
import { ITEM_TYPES, TYPES } from '../features/vault/item-types.ts';
import { ItemDetail } from '../features/vault/ItemDetail.tsx';
import { ItemEditor } from '../features/vault/ItemEditor.tsx';
import { ItemList } from '../features/vault/ItemList.tsx';
import { Sidebar } from '../features/vault/Sidebar.tsx';
import { sync, useVault } from '../features/vault/store.ts';

const SYNC_EVERY_MS = 60_000;

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable]');

/** Everything under /app: sidebar, list and detail. One pane at a time on small screens. */
export function VaultPage() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const searchBox = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState<'menu' | 'new' | null>(null);
  const inPane = pathname !== '/app/vault';
  const readOnly = useVault((state) => state.tamper !== null);

  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) void sync();
    };
    const timer = setInterval(refresh, SYNC_EVERY_MS);
    addEventListener('focus', refresh);
    return () => {
      clearInterval(timer);
      removeEventListener('focus', refresh);
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return;
      const key = event.key.toLowerCase();
      if (key === 'l') return lock('manual');
      if (document.querySelector('dialog[open]')) return;
      if (key === 'n' && !readOnly) setOpen('new');
      else if (key === '/') searchBox.current?.focus();
      else if (key === 'e' && !readOnly && /^\/app\/vault\/[\da-f-]{36}$/.test(pathname)) {
        void navigate(`${pathname}/edit${search}`);
      } else return;
      event.preventDefault();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [navigate, pathname, search, readOnly]);

  return (
    <div className="flex h-dvh flex-col">
      <Banners />
      <div className="grid min-h-0 flex-1 lg:grid-cols-[248px_360px_minmax(0,1fr)]">
        <div className="hidden overflow-y-auto border-r border-line bg-raised lg:block">
          <Sidebar />
        </div>
        <div
          className={`min-w-0 overflow-y-auto border-line lg:block lg:border-r ${inPane ? 'hidden' : ''}`}
        >
          <ItemList
            searchRef={searchBox}
            onNew={() => setOpen('new')}
            onMenu={() => setOpen('menu')}
          />
        </div>
        <main className={`min-w-0 overflow-y-auto lg:block ${inPane ? '' : 'hidden'}`}>
          {inPane && (
            <Link
              to={`/app/vault${search}`}
              className="inline-flex min-h-11 items-center px-5 pt-3 text-fg-secondary hover:text-fg lg:hidden"
            >
              ← Back to the list
            </Link>
          )}
          <Routes>
            <Route path="vault" element={<NothingSelected />} />
            <Route path="vault/new/:type" element={<ItemEditor />} />
            <Route path="vault/:id" element={<ItemDetail />} />
            <Route path="vault/:id/edit" element={<ItemEditor />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/app/vault" replace />} />
          </Routes>
        </main>
      </div>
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
                    to={`/app/vault/new/${type}${search}`}
                    onClick={() => setOpen(null)}
                    className="flex min-h-14 items-center gap-3 rounded-lg border border-line px-4 font-medium hover:border-fg-muted"
                  >
                    <Icon aria-hidden="true" size={20} className="text-accent" /> {label}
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
    </div>
  );
}

function NothingSelected() {
  return (
    <div className="bg-fortress flex h-full items-center justify-center p-8 text-fg-secondary">
      <p>Choose an item to see its details.</p>
    </div>
  );
}

function Banners() {
  const { tamper, syncError } = useVault();
  const [onlyPasskey, setOnlyPasskey] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => {
    listPasskeys().then(
      (passkeys) => setOnlyPasskey(passkeys.length === 1),
      () => undefined, // not worth an error
    );
  }, [pathname]);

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
      {onlyPasskey && pathname !== '/app/settings' && (
        <Banner tone="warn" icon={<KeyRound aria-hidden="true" size={20} />}>
          You have only one passkey. If you lose that device, you can’t sign in.{' '}
          <Link to="/app/settings" className="font-semibold underline">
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
