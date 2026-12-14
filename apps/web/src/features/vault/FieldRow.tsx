import { ExternalLink, Eye, EyeOff } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { CopyButton } from '../../components/CopyButton.tsx';
import { Shimmer } from '../../components/Shimmer.tsx';
import { IconButton } from '../../components/ui.tsx';
import { TotpCode, useCode } from '../authenticator/TotpCode.tsx';
import { type Field, safeUrl } from './item-types.ts';

const REVEAL_MS = 30_000;
const DOTS = '••••••••';

/** One value with its actions. Secrets always show 8 dots, so their length stays private. */
type RowProps = { field: Field; value: string; shimmer?: boolean; children?: ReactNode };

export function FieldRow({ field, value, shimmer = false, children }: RowProps) {
  const { label, kind, options } = field;
  const secret = kind === 'secret' || kind === 'secretText' || kind === 'digits';
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setShown(false), REVEAL_MS);
    return () => clearTimeout(timer);
  }, [shown]);

  if (kind === 'totp') return <CodeRow label={label} uri={value} />;

  let text = options?.[value] ?? value;
  if (kind === 'date') text = value.split('-').reverse().join('/');
  if (kind === 'digits') {
    text = shown ? value.replace(/(.{4})(?=.)/g, '$1 ') : `•••• •••• ${value.slice(-4)}`;
  } else if (secret && !shown) text = DOTS;

  return (
    // Only dt and dd may be in here, so the buttons are a second dd, placed beside the value.
    <div className={`relative py-3.5 pl-4 ${secret ? 'pr-26' : 'pr-15'}`}>
      <dt className="text-[13px] leading-5 text-fg-secondary">{label}</dt>
      <dd>
        {kind === 'lines' ? (
          value.split('\n').map((line) => <Website key={line} text={line} />)
        ) : (
          <span
            // A new key restarts the animation when the value is revealed.
            key={String(shown)}
            className={`inline-block max-w-full break-words whitespace-pre-wrap ${secret ? 'font-mono text-sm leading-6 font-medium' : ''} ${shown ? 'motion-safe:animate-reveal' : ''}`}
          >
            {secret ? text : <Shimmer text={text} on={shimmer} />}
          </span>
        )}
        {children}
      </dd>
      <dd className="absolute top-2.5 right-2 flex gap-2">
        {secret && (
          <IconButton
            label={`${shown ? 'Hide' : 'Show'} ${label}`}
            onClick={() => setShown(!shown)}
          >
            {shown ? <EyeOff size={18} /> : <Eye size={18} />}
          </IconButton>
        )}
        {kind !== 'lines' && <CopyButton label={`Copy ${label}`} value={value} />}
      </dd>
    </div>
  );
}

/** The seed itself is only in the editor: this code is what the owner needs. */
function CodeRow({ label, uri }: { label: string; uri: string }) {
  const code = useCode(uri);
  return (
    <div className="relative py-3.5 pr-15 pl-4">
      <dt className="text-[13px] leading-5 text-fg-secondary">{label}</dt>
      <dd>
        <TotpCode code={code} />
      </dd>
      <dd className="absolute top-2.5 right-2">
        {code && <CopyButton label={`Copy ${label}`} value={code.code} />}
      </dd>
    </div>
  );
}

function Website({ text }: { text: string }) {
  const url = safeUrl(text);
  if (!url) return <span className="block">{text}</span>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="flex items-center gap-1.5 text-accent underline-offset-4 hover:underline"
    >
      <span className="min-w-0 break-all">{text}</span>
      <ExternalLink aria-label="(opens in a new tab)" size={14} className="shrink-0" />
    </a>
  );
}
