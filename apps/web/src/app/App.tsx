import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { Button, CardPage, ErrorNote } from '../components/ui.tsx';
import { startAutoLock } from '../features/auth/auto-lock.ts';
import { LockPage } from '../features/auth/LockPage.tsx';
import { LoginPage } from '../features/auth/LoginPage.tsx';
import { RecoverPage } from '../features/auth/RecoverPage.tsx';
import { RecoveryKit } from '../features/auth/RecoveryKit.tsx';
import { SetupPage } from '../features/auth/SetupPage.tsx';
import { restore } from '../features/auth/vault-session.ts';
import { messageOf } from '../lib/errors.ts';
import { useSession } from '../lib/session.ts';

// A separate download, so the sign-in screen stays small.
const VaultPage = lazy(() =>
  import('./VaultPage.tsx').then((module) => ({ default: module.VaultPage })),
);

const SecurityPage = lazy(() =>
  import('../features/about/SecurityPage.tsx').then((module) => ({
    default: module.SecurityPage,
  })),
);

const HOME = '/app/vault';

export function App() {
  const phase = useSession((state) => state.phase);
  const [error, setError] = useState('');

  const load = useCallback(
    () => restore().catch((failure: unknown) => setError(messageOf(failure))),
    [],
  );
  useEffect(() => void load(), [load]);
  useEffect(() => (phase === 'unlocked' ? startAutoLock() : undefined), [phase]);

  if (phase === 'loading') {
    if (!error) return <Loading />;
    return (
      <CardPage>
        <div className="flex flex-col gap-4">
          <ErrorNote>{error}</ErrorNote>
          <Button
            onClick={() => {
              setError('');
              void load();
            }}
          >
            Try again
          </Button>
        </div>
      </CardPage>
    );
  }
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/setup" element={<SetupPage />} />
        <Route path="/login" element={<Only when="anonymous" page={<LoginPage />} />} />
        <Route path="/recover" element={<Only when="anonymous" page={<RecoverPage />} />} />
        <Route path="/lock" element={<Only when="locked" page={<LockPage />} />} />
        <Route
          path="/security"
          element={
            <Suspense fallback={<Loading />}>
              <SecurityPage />
            </Suspense>
          }
        />
        <Route path="/app" element={<VaultGuard />}>
          <Route path="*" element={<VaultPage />} />
        </Route>
        <Route path="*" element={<Navigate to={HOME} replace />} />
      </Routes>
    </BrowserRouter>
  );
}

/** Everything under /app needs the keys. Remembers where the owner wanted to go. */
function VaultGuard() {
  const { phase, info } = useSession();
  const { pathname } = useLocation();
  if (phase !== 'unlocked') {
    const to = phase === 'locked' ? '/lock' : '/login';
    return <Navigate to={to} replace state={{ from: pathname }} />;
  }
  if (!info?.recoveryKitConfirmed) {
    return (
      <CardPage wide>
        <RecoveryKit />
      </CardPage>
    );
  }
  return (
    <Suspense fallback={<Loading />}>
      <Outlet />
    </Suspense>
  );
}

const Loading = () => (
  <div
    role="status"
    aria-label="Loading"
    className="bg-fortress flex min-h-dvh items-center justify-center"
  >
    <img src="/favicon.svg" alt="" width={44} height={44} />
  </div>
);

/** The sign-in and lock screens. Once the state changes, moves on. */
function Only({ when, page }: { when: 'anonymous' | 'locked'; page: React.ReactNode }) {
  const phase = useSession((state) => state.phase);
  const state = useLocation().state as { from?: string } | null;
  if (phase === when) return page;
  const to = { anonymous: '/login', locked: '/lock', unlocked: state?.from ?? HOME, loading: HOME };
  return <Navigate to={to[phase]} replace state={state} />;
}
