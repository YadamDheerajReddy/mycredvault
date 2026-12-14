import { gradeOf } from './health.ts';

/** The score from 0 to 100 as a ring in the signature gradient. */
export function ScoreRing({ score }: { score: number }) {
  return (
    <div
      role="img"
      aria-label={`Security Score ${score} out of 100: ${gradeOf(score)}`}
      className="relative size-44 shrink-0"
    >
      <svg viewBox="0 0 120 120" className="size-full -rotate-90">
        <defs>
          <linearGradient id="score" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" className="[stop-color:var(--color-accent)]" />
            <stop offset="100%" className="[stop-color:var(--color-glow)]" />
          </linearGradient>
        </defs>
        <circle cx="60" cy="60" r="52" fill="none" strokeWidth="9" className="stroke-line" />
        <circle
          cx="60"
          cy="60"
          r="52"
          fill="none"
          stroke="url(#score)"
          strokeWidth="9"
          strokeLinecap="round"
          pathLength="100"
          strokeDasharray={`${score} 100`}
          className="transition-all duration-700 ease-out motion-reduce:transition-none"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-5xl leading-none font-bold tracking-tight tabular-nums">{score}</span>
        <span className="small mt-1 text-fg-secondary">{gradeOf(score)}</span>
      </div>
    </div>
  );
}
