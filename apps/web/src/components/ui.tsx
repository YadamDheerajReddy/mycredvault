import { CircleAlert, Eye, EyeOff, LoaderCircle, type LucideIcon } from 'lucide-react';
import {
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type SelectHTMLAttributes,
  useId,
  useState,
} from 'react';

export const BUTTON_BASE =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 font-medium transition disabled:cursor-not-allowed disabled:opacity-60';
export const BUTTON = {
  primary: 'bg-linear-135 from-accent to-accent text-ink hover:to-glow',
  secondary: 'border border-line bg-overlay text-fg hover:border-fg-muted',
  ghost: 'text-fg-secondary hover:text-fg',
  danger: 'bg-danger text-ink hover:opacity-90',
};

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof BUTTON;
  busy?: boolean;
};

export function Button({
  variant = 'primary',
  busy = false,
  disabled,
  children,
  className = '',
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || busy}
      aria-busy={busy}
      className={`${BUTTON_BASE} ${BUTTON[variant]} ${className}`}
      {...props}
    >
      {busy && <LoaderCircle aria-hidden="true" size={18} className="motion-safe:animate-spin" />}
      {children}
    </button>
  );
}

/** A square button with only an icon. The label is read aloud and shown as a tooltip. */
export function IconButton({
  label,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`flex size-11 shrink-0 items-center justify-center rounded-lg text-fg-secondary transition-colors hover:bg-overlay hover:text-fg disabled:opacity-50 ${className}`}
      {...props}
    />
  );
}

type ChoiceProps<T extends string> = {
  label: string;
  options: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
};

/** Two to four options side by side. Radio buttons underneath, so arrow keys work. */
export function Choice<T extends string>({ label, options, value, onChange }: ChoiceProps<T>) {
  const name = useId();
  return (
    <fieldset className="flex rounded-lg border border-line bg-base p-1">
      <legend className="sr-only">{label}</legend>
      {Object.entries<string>(options).map(([key, text]) => (
        <label
          key={key}
          className="flex min-h-9 flex-1 cursor-pointer items-center justify-center rounded-md px-3 text-center font-medium text-fg-secondary has-checked:bg-accent/12 has-checked:text-fg has-focus-visible:outline-2 has-focus-visible:outline-accent"
        >
          <input
            type="radio"
            name={name}
            checked={key === value}
            onChange={() => onChange(key as T)}
            className="sr-only"
          />
          {text}
        </label>
      ))}
    </fieldset>
  );
}

export function EmptyState(props: { icon: LucideIcon; title: string; children?: ReactNode }) {
  const Icon = props.icon;
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <span className="flex size-16 items-center justify-center rounded-2xl bg-accent/12 text-accent">
        <Icon aria-hidden="true" size={28} strokeWidth={1.75} />
      </span>
      <p className="heading-2 text-balance">{props.title}</p>
      {props.children}
    </div>
  );
}

/** Keyboard keys, separated by spaces. */
export const Keys = ({ keys }: { keys: string }) => (
  <>
    {keys.split(' ').map((key) => (
      <kbd
        key={key}
        className="mr-1 inline-block min-w-6 rounded-md border border-line bg-base px-1.5 text-center font-sans text-xs leading-5 text-fg"
      >
        {key}
      </kbd>
    ))}
  </>
);

export const LABEL = 'text-[13px] leading-5 font-medium text-fg-secondary';
export const INPUT =
  'min-h-11 w-full rounded-lg border border-line bg-base px-3 text-fg placeholder:text-fg-muted';

type InputProps = InputHTMLAttributes<HTMLInputElement> & { label: string; mono?: boolean };

export function TextField({ label, mono = false, className = '', ...props }: InputProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5 text-left">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <input id={id} className={`${INPUT} ${mono ? 'font-mono' : ''} ${className}`} {...props} />
    </div>
  );
}

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  label: string;
  options: Record<string | number, string>;
};

export function SelectField({ label, options, ...props }: SelectProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <select id={id} className={INPUT} {...props}>
        {Object.entries(options).map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Passwords are left in the input itself and never copied into React state. */
export function PasswordField({ label, className = '', ...props }: Omit<InputProps, 'mono'>) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const onKey = (event: KeyboardEvent) => setCapsLock(event.getModifierState('CapsLock'));
  return (
    <div className="flex flex-col gap-1.5 text-left">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={shown ? 'text' : 'password'}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          required
          onKeyDown={onKey}
          onKeyUp={onKey}
          onBlur={() => setCapsLock(false)}
          className={`${INPUT} pr-12 ${shown ? 'font-mono' : ''} ${className}`}
          {...props}
        />
        <button
          type="button"
          aria-label={shown ? 'Hide password' : 'Show password'}
          onClick={() => setShown(!shown)}
          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-lg text-fg-secondary hover:text-fg"
        >
          {shown ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
      {capsLock && <p className="text-[13px] leading-5 text-warn">Caps Lock is on.</p>}
    </div>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-left text-[13px] leading-5 motion-safe:animate-shake"
    >
      <CircleAlert aria-hidden="true" size={18} className="mt-px shrink-0 text-danger" />
      <span>{children}</span>
    </p>
  );
}

type CardPageProps = { children: ReactNode; wide?: boolean; backdrop?: ReactNode };

/** A centred card on the dark grid, used by every screen shown before the vault. */
export function CardPage({ children, wide = false, backdrop }: CardPageProps) {
  return (
    <main className="bg-fortress relative flex min-h-dvh flex-col items-center justify-center px-4 py-10 print:min-h-0 print:bg-none print:p-0">
      {backdrop}
      <div
        className={`card relative w-full rounded-2xl p-6 motion-safe:animate-rise sm:p-8 print:border-0 print:bg-white print:p-0 ${wide ? 'max-w-xl' : 'max-w-100'}`}
      >
        {children}
      </div>
    </main>
  );
}

export function Heading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 text-center print:hidden">
      <h1 className="heading-1 text-balance">{title}</h1>
      {children && <p className="text-pretty text-fg-secondary">{children}</p>}
    </div>
  );
}
