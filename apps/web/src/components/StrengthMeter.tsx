const LEVELS = [
  { text: 'Very easy to guess', color: 'bg-danger' },
  { text: 'Easy to guess', color: 'bg-danger' },
  { text: 'Could be stronger', color: 'bg-warn' },
  { text: 'Strong', color: 'bg-accent' },
  { text: 'Very strong', color: 'bg-accent' },
] as const;

type Props = {
  /** 0 to 4, or nothing while it is unknown. */
  score: number | null | undefined;
  detail?: string | null | undefined;
  /** Reads changes aloud, for a password that is being typed. */
  live?: boolean;
};

/** Five segments with words next to them, because colour alone is not enough. */
export function StrengthMeter({ score, detail, live = false }: Props) {
  const level = score == null ? undefined : LEVELS[score];
  return (
    <div className="flex flex-col gap-2">
      <div aria-hidden="true" className="grid grid-cols-5 gap-1.5">
        {LEVELS.map(({ text }, i) => (
          <span
            key={text}
            className={`h-1.5 rounded-full transition-colors ${level && i <= (score ?? 0) ? level.color : 'bg-line'}`}
          />
        ))}
      </div>
      <p role={live ? 'status' : undefined} className="small min-h-5 text-left text-fg-secondary">
        {level && `${level.text}.${detail ? ` ${detail}` : ''}`}
      </p>
    </div>
  );
}
