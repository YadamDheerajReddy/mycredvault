import { uuidv7 } from '@mcv/shared';
import { Plus, Timer } from 'lucide-react';
import { type SubmitEvent, useId, useState } from 'react';
import { Link } from 'react-router';
import { copyAndTell } from '../../components/CopyButton.tsx';
import { Dialog } from '../../components/Dialog.tsx';
import { showToast } from '../../components/toast.tsx';
import { Button, EmptyState, ErrorNote, INPUT, LABEL, TextField } from '../../components/ui.tsx';
import { messageOf } from '../../lib/errors.ts';
import { fromValues, subtitle } from '../vault/item-types.ts';
import { Monogram } from '../vault/Monogram.tsx';
import { changeItem, saveItem, useVault, type VaultItem } from '../vault/store.ts';
import { parseTotp, seedsOf } from './totp.ts';
import { TotpCode, useCode } from './TotpCode.tsx';
import { TotpInput } from './TotpInput.tsx';

/** /app/authenticator */
export function AuthenticatorPage() {
  const { items, tamper } = useVault();
  const [adding, setAdding] = useState(false);
  const codes = items
    .filter(({ item }) => item.trashedAt === undefined)
    .flatMap((entry) => seedsOf(entry.item).map((seed) => ({ ...seed, entry })));
  const add = (
    <Button onClick={() => setAdding(true)} disabled={tamper !== null}>
      <Plus aria-hidden="true" size={18} /> Add a code
    </Button>
  );
  return (
    <div className="@container mx-auto flex min-h-full w-full max-w-5xl flex-col gap-6 p-5 sm:p-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="heading-1">Authenticator</h1>
          <p className="text-pretty text-fg-secondary">
            One-time codes for your other accounts. Click one to copy it.
          </p>
        </div>
        {codes.length > 0 && add}
      </header>
      {codes.length > 0 ? (
        <ul className="grid grid-cols-1 gap-3 @md:grid-cols-2 @3xl:grid-cols-3">
          {codes.map(({ id, uri, label, entry }) => (
            <CodeCard key={`${entry.id}-${id}`} entry={entry} uri={uri} label={label} />
          ))}
        </ul>
      ) : (
        <EmptyState icon={Timer} title="No codes yet">
          <p className="max-w-sm text-pretty text-fg-secondary">
            When a site offers an authenticator app for two-step sign-in, add its QR code here.
          </p>
          {add}
        </EmptyState>
      )}
      {adding && <AddCode onClose={() => setAdding(false)} />}
    </div>
  );
}

function CodeCard({ entry, uri, label }: { entry: VaultItem; uri: string; label: string }) {
  const code = useCode(uri);
  const name = [entry.item.title, label].filter(Boolean).join(' · ');
  return (
    <li className="card relative flex flex-col gap-3 p-4 transition-colors hover:border-fg-muted">
      <div className="flex items-center gap-3">
        <Monogram item={entry.item} />
        <div className="min-w-0">
          {/* Above the button that fills the card. */}
          <Link
            to={`/app/vault/${entry.id}`}
            className="relative z-1 block truncate font-medium hover:underline"
          >
            {name}
          </Link>
          <p className="small truncate text-fg-secondary">{subtitle(entry.item)}</p>
        </div>
      </div>
      <div className="flex items-center [&>span]:w-full [&>span]:justify-between">
        <TotpCode code={code} large />
      </div>
      {code && (
        <button
          type="button"
          aria-label={`Copy the code of ${name}`}
          onClick={() => void copyAndTell(code.code)}
          className="absolute inset-0 rounded-xl"
        />
      )}
    </li>
  );
}

/** Adds a code to a login that has none, or makes a new login for it. */
function AddCode({ onClose }: { onClose: () => void }) {
  const items = useVault((state) => state.items);
  const id = useId();
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const logins = items.filter(
    ({ item }) => item.type === 'login' && !item.totp && item.trashedAt === undefined,
  );

  const save = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const totp = data.get('totp') as string;
    if (!parseTotp(totp)) {
      return setError('That is not a setup key. It has only the letters A to Z and digits 2 to 7.');
    }
    setBusy(true);
    setError('');
    try {
      const title = (data.get('title') as string | null) ?? 'Code';
      const made = fromValues('login', { title, totp });
      if (!target) await saveItem(uuidv7(), 0, made);
      else await changeItem(target, { totp: made.totp, updatedAt: Date.now() });
      showToast('Saved');
      onClose();
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  };

  return (
    <Dialog title="Add a one-time code" onClose={onClose}>
      <form onSubmit={(event) => void save(event)} className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-key`} className={LABEL}>
            Setup key
          </label>
          <TotpInput id={`${id}-key`} name="totp" required aria-describedby={`${id}-hint`} />
          <p id={`${id}-hint`} className="small text-fg-secondary">
            Choose a screenshot or photo of the site’s QR code, or type the key shown next to it.
            The picture stays on this device.
          </p>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-target`} className={LABEL}>
            Save it to
          </label>
          <select
            id={`${id}-target`}
            value={target}
            onChange={(event) => setTarget(event.target.value)}
            className={INPUT}
          >
            <option value="">A new login</option>
            {logins.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.item.title}
              </option>
            ))}
          </select>
        </div>
        {!target && (
          <TextField label="Name" name="title" maxLength={500} autoComplete="off" required />
        )}
        <ErrorNote>{error}</ErrorNote>
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={busy}>
            Save code
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
