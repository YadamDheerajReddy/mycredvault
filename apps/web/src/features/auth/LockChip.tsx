import { LockKeyhole, LockKeyholeOpen } from 'lucide-react';
import { useEffect, useState } from 'react';
import { IconButton } from '../../components/ui.tsx';
import { msUntilLock } from './auto-lock.ts';
import { lock } from './vault-session.ts';

const clock = () => {
  const seconds = Math.ceil(msUntilLock() / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/** Shows that the vault is open and when it will lock by itself, with a button to lock it. */
export function LockChip() {
  const [left, setLeft] = useState(clock);
  useEffect(() => {
    const timer = setInterval(() => setLeft(clock()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="flex items-center rounded-full border border-accent/40 bg-accent/12 pl-3">
      <LockKeyholeOpen aria-hidden="true" size={16} className="mr-2 shrink-0 text-accent" />
      <p className="small min-w-0 flex-1 truncate">
        <span className="font-medium">Unlocked</span>{' '}
        <span className="text-fg-secondary tabular-nums">· locks in {left}</span>
      </p>
      <IconButton label="Lock" title="Lock (L)" onClick={() => lock('manual')}>
        <LockKeyhole aria-hidden="true" size={18} />
      </IconButton>
    </div>
  );
}
