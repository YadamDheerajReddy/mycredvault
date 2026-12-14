import { RefreshCw } from 'lucide-react';
import { type ReactNode, useEffect, useId, useState } from 'react';
import { CopyButton } from '../../components/CopyButton.tsx';
import { StrengthMeter } from '../../components/StrengthMeter.tsx';
import { Choice, IconButton, INPUT, LABEL } from '../../components/ui.tsx';
import {
  crackTime,
  keep,
  levelOf,
  make,
  type Options,
  SEPARATORS,
  SETS,
  useGenerator,
} from './options.ts';

const MODES = { password: 'Password', passphrase: 'Passphrase' };

/** The generator itself, used by its own page and by the editor. */
export function Generator({ children }: { children?: (value: string) => ReactNode }) {
  const { options, value, bits } = useGenerator();
  const [turns, setTurns] = useState(0);
  const id = useId();
  useEffect(() => void make(), []);
  const change = (part: Partial<Options>) => void make(part);

  return (
    <div className="flex flex-col gap-5">
      <Choice
        label="Kind"
        options={MODES}
        value={options.mode}
        onChange={(mode) => change({ mode })}
      />
      <div className="card flex items-center gap-1 bg-base py-2 pr-2 pl-4">
        <output
          aria-label="Generated value"
          className="min-h-14 min-w-0 flex-1 content-center font-mono text-xl break-all"
        >
          {value}
        </output>
        <IconButton
          label="Make another"
          onClick={() => {
            keep(value);
            setTurns(turns + 1);
            void make();
          }}
        >
          <RefreshCw
            key={turns}
            aria-hidden="true"
            size={18}
            className={turns > 0 ? 'motion-safe:animate-[spin_400ms_ease-out]' : ''}
          />
        </IconButton>
        <span onClickCapture={() => keep(value)} className="contents">
          <CopyButton label="Copy generated value" value={value} />
        </span>
      </div>
      <StrengthMeter
        score={levelOf(bits)}
        detail={`${Math.floor(bits)} bits. Guessing it at 10 billion tries a second would take ${crackTime(bits)}.`}
      />

      {options.mode === 'password' ? (
        <>
          <Slider
            label="Length"
            min={8}
            max={128}
            value={options.length}
            onChange={(length) => change({ length })}
          />
          <fieldset className="grid gap-1 sm:grid-cols-2">
            <legend className={`${LABEL} pb-1`}>Characters</legend>
            {Object.entries(SETS).map(([key, text]) => {
              const set = key as keyof typeof SETS;
              const on = options.sets.includes(set);
              return (
                <Check
                  key={set}
                  label={text}
                  checked={on}
                  disabled={on && options.sets.length === 1}
                  onChange={() =>
                    change({
                      sets: on
                        ? options.sets.filter((each) => each !== set)
                        : [...options.sets, set],
                    })
                  }
                />
              );
            })}
            <Check
              label="Avoid look-alikes (I, l, 1, O, 0)"
              checked={options.avoidLookalikes}
              onChange={(avoidLookalikes) => change({ avoidLookalikes })}
            />
          </fieldset>
        </>
      ) : (
        <>
          <Slider
            label="Words"
            min={4}
            max={12}
            value={options.words}
            onChange={(count) => change({ words: count })}
          />
          <div className="flex flex-col gap-1.5">
            <label htmlFor={id} className={LABEL}>
              Between the words
            </label>
            <select
              id={id}
              className={INPUT}
              value={options.separator}
              onChange={(event) => change({ separator: event.target.value })}
            >
              {Object.entries(SEPARATORS).map(([key, text]) => (
                <option key={key} value={key}>
                  {text}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-1 sm:grid-cols-2">
            <Check
              label="Capital first letters"
              checked={options.capitalize}
              onChange={(capitalize) => change({ capitalize })}
            />
            <Check
              label="Add a number"
              checked={options.includeNumber}
              onChange={(includeNumber) => change({ includeNumber })}
            />
          </div>
        </>
      )}
      {children?.(value)}
    </div>
  );
}

type SliderProps = {
  label: string;
  min: number;
  max: number;
  value: number;
  onChange: (value: number) => void;
};

function Slider({ label, value, onChange, ...range }: SliderProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex justify-between">
        <label htmlFor={id} className={LABEL}>
          {label}
        </label>
        <span aria-hidden="true" className="font-medium tabular-nums">
          {value}
        </span>
      </div>
      <input
        id={id}
        type="range"
        value={value}
        onChange={(event) => onChange(event.target.valueAsNumber)}
        className="h-11 w-full accent-accent"
        {...range}
      />
    </div>
  );
}

type CheckProps = {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
};

function Check({ label, checked, disabled, onChange }: CheckProps) {
  return (
    <label className="flex min-h-11 items-center gap-3 rounded-lg px-1">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="size-5 shrink-0 accent-accent"
      />
      {label}
    </label>
  );
}
