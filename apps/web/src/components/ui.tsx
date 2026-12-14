import { CircleAlert, Eye, EyeOff, LoaderCircle } from 'lucide-react';
import {
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  useId,
  useState,
} from 'react';

export const BUTTON_BASE =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60';
export const BUTTON = {
  primary: 'bg-accent text-base-ink hover:bg-emerald-400',
  secondary: 'border border-line bg-overlay text-fg hover:border-fg-muted',
  ghost: 'text-fg-secondary hover:text-fg',
  danger: 'bg-danger text-base-ink hover:bg-rose-400',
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

/** A centred card on the dark grid, used by every screen shown before the vault. */
export function CardPage({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <main className="bg-fortress flex min-h-dvh flex-col items-center justify-center px-4 py-10 print:min-h-0 print:bg-none print:p-0">
      <div
        className={`w-full rounded-2xl border border-line bg-raised p-6 inset-shadow-[0_1px_0_rgb(255_255_255/0.04)] motion-safe:animate-rise sm:p-8 print:border-0 print:bg-white print:p-0 ${wide ? 'max-w-xl' : 'max-w-100'}`}
      >
        {children}
      </div>
    </main>
  );
}

export function Heading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 text-center print:hidden">
      <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
      {children && <p className="text-pretty text-fg-secondary">{children}</p>}
    </div>
  );
}
