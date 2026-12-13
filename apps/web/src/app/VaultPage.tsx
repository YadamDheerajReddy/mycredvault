import { LockKeyhole, LockKeyholeOpen, LogOut } from 'lucide-react';
import { useEffect } from 'react';
import { Button } from '../components/ui.tsx';
import { lock, signOut } from '../features/auth/vault-session.ts';

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable]');

/** The empty vault. Items arrive in Phase 3. */
export function VaultPage() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return;
      if (event.key.toLowerCase() === 'l') lock('manual');
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="bg-fortress flex min-h-dvh flex-col">
      <header className="flex items-center gap-3 border-b border-line bg-raised px-4 py-2">
        <img src="/favicon.svg" alt="" width={28} height={28} />
        <p className="flex-1 font-semibold">MyCredVault</p>
        <Button variant="secondary" onClick={() => lock('manual')} title="Lock (L)">
          <LockKeyhole aria-hidden="true" size={18} /> Lock
        </Button>
        <Button variant="ghost" onClick={() => void signOut()}>
          <LogOut aria-hidden="true" size={18} /> Sign out
        </Button>
      </header>
      <main className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center motion-safe:animate-rise">
        <span className="flex size-18 items-center justify-center rounded-full bg-accent/12 text-accent">
          <LockKeyholeOpen aria-hidden="true" size={36} strokeWidth={1.75} />
        </span>
        <h1 className="text-2xl font-semibold tracking-tight">Your vault is open</h1>
        <p className="max-w-md text-pretty text-fg-secondary">
          It is empty for now. Adding logins, cards and notes is the next thing being built.
        </p>
      </main>
    </div>
  );
}
