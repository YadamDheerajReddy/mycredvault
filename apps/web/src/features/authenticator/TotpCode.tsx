import { useEffect, useState } from 'react';
import { type Code, codeAt, grouped } from './totp.ts';

const LAST_SECONDS = 5;

/** The code of this moment. Changes by itself. */
export function useCode(uri: string): Code | null {
  const [second, setSecond] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    // Faster than needed, so a code never stays on the screen after it has ended.
    const timer = setInterval(() => setSecond(Math.floor(Date.now() / 1000)), 250);
    return () => clearInterval(timer);
  }, []);
  return codeAt(uri, second * 1000);
}

export function TotpCode({ code, large = false }: { code: Code | null; large?: boolean }) {
  if (!code) return <span className="text-danger">This setup key can’t be read.</span>;
  const { left, period } = code;
  const ending = left <= LAST_SECONDS;
  return (
    <span className="flex items-center gap-3">
      <span
        className={`font-mono font-medium tabular-nums ${large ? 'text-[28px] leading-9' : 'text-lg leading-7'}`}
      >
        {grouped(code.code)}
      </span>
      <span
        className={`relative flex size-8 shrink-0 items-center justify-center ${ending ? 'text-warn' : 'text-accent'}`}
      >
        <svg viewBox="0 0 36 36" aria-hidden="true" className="absolute size-8 -rotate-90">
          <circle cx="18" cy="18" r="16" fill="none" stroke="var(--color-line)" strokeWidth="2.5" />
          <circle
            cx="18"
            cy="18"
            r="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            pathLength={period}
            strokeDasharray={`${left} ${period}`}
          />
        </svg>
        <span className="text-xs font-medium tabular-nums">
          {left}
          <span className="sr-only"> seconds left</span>
        </span>
      </span>
    </span>
  );
}
