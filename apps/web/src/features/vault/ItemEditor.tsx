import { uuidv7 } from '@mcv/shared';
import type { Item, ItemType } from '@mcv/shared/vault';
import { Eye, EyeOff, WandSparkles } from 'lucide-react';
import { type SubmitEvent, useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate, useParams } from 'react-router';
import { Dialog } from '../../components/Dialog.tsx';
import { StrengthMeter } from '../../components/StrengthMeter.tsx';
import { Button, ErrorNote, INPUT, LABEL } from '../../components/ui.tsx';
import { showToast } from '../../components/toast.tsx';
import { messageOf } from '../../lib/errors.ts';
import { checkStrength } from '../auth/strength.ts';
import { Generator } from '../generator/Generator.tsx';
import { keep } from '../generator/options.ts';
import { TotpInput } from '../authenticator/TotpInput.tsx';
import { ConflictDialog } from './ConflictDialog.tsx';
import { CustomFields } from './CustomFields.tsx';
import {
  type Field,
  formFields,
  fromValues,
  isItemType,
  toValues,
  type Values,
  nounOf,
} from './item-types.ts';
import {
  type Draft,
  dropDraft,
  EditConflict,
  peekDraft,
  saveItem,
  useVault,
  type VaultItem,
  watchForm,
} from './store.ts';

const read = (form: HTMLFormElement): Values =>
  Object.fromEntries([...new FormData(form)].map(([name, value]) => [name, value as string]));

/** /app/vault/new/:type and /app/vault/:id/edit */
export function ItemEditor() {
  const { id, type } = useParams();
  const ready = useVault((state) => state.ready);
  const existing = useVault((state) => state.items.find((entry) => entry.id === id));
  const newType = isItemType(type) ? type : undefined;
  if (!ready) return null;
  // The key starts a fresh form when the address changes, but not when a sync does.
  if (existing) return <EditorForm key={id} type={existing.item.type} existing={existing} />;
  if (newType) return <EditorForm key={newType} type={newType} />;
  return <p className="p-6 text-fg-secondary">This item is no longer in your vault.</p>;
}

/** What the form was opened with. It stays the same while the owner types. */
type Start = { id: string; base: number; previous: Item | undefined; values: Values };

function EditorForm({ type, existing }: { type: ItemType; existing?: VaultItem }) {
  const noun = nounOf(type);
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const folders = useVault((state) => state.folders);
  const form = useRef<HTMLFormElement>(null);
  const [draft] = useState<Draft | null>(() => peekDraft(pathname));
  const [start, setStart] = useState<Start>(() => ({
    id: existing?.id ?? uuidv7(),
    base: existing?.revision ?? 0,
    previous: existing?.item,
    values: existing ? toValues(existing.item) : {},
    ...(draft && { id: draft.id, base: draft.base }),
  }));
  const [conflict, setConflict] = useState<{ mine: Values; latest: VaultItem } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(dropDraft, []);
  useEffect(
    () =>
      watchForm(() => {
        if (!form.current) return null;
        const values = read(form.current);
        const changed = Object.entries(values).some(([k, v]) => v !== (start.values[k] ?? ''));
        return changed || draft ? { path: pathname, id: start.id, base: start.base, values } : null;
      }),
    [pathname, start, draft],
  );

  const save = async (values: Values, { id, base, previous }: Start) => {
    setBusy(true);
    setError('');
    try {
      await saveItem(id, base, fromValues(type, values, previous));
      showToast('Saved');
      await navigate(`/app/vault/${id}${search}`, { replace: true, state: { saved: true } });
    } catch (failure) {
      setBusy(false);
      if (!(failure instanceof EditConflict)) setError(messageOf(failure));
      else if (failure.latest) setConflict({ mine: values, latest: failure.latest });
      else {
        setStart({ id: uuidv7(), base: 0, previous, values: start.values });
        setError('This item was deleted on another device. Save again to keep it as a new one.');
      }
    }
  };

  const initial = draft?.values ?? start.values;
  return (
    <>
      <form
        ref={form}
        autoComplete="off"
        onSubmit={(event: SubmitEvent<HTMLFormElement>) => {
          event.preventDefault();
          void save(read(event.currentTarget), start);
        }}
        className="mx-auto flex w-full max-w-xl flex-col gap-5 p-5 sm:p-8"
      >
        <h1 className="heading-2 tracking-tight">{existing ? `Edit ${noun}` : `New ${noun}`}</h1>
        {draft && (
          <p role="status" className="text-[13px] leading-5 text-fg-secondary">
            Your unsaved changes were kept while the vault was locked.
          </p>
        )}
        {formFields(type).map((field, i) => {
          const { name } = field;
          const value = initial[name] ?? '';
          if (field.kind === 'custom') {
            return <CustomFields key={name} name={name} initial={value} />;
          }
          const options = Object.fromEntries(folders.map((f) => [f.id, f.name]));
          return (
            <FieldInput
              key={name}
              autoFocus={i === 0}
              initial={value}
              field={name === 'folderId' ? { ...field, options } : field}
            />
          );
        })}
        <ErrorNote>{error}</ErrorNote>
        <div className="flex gap-3">
          <Button type="submit" busy={busy}>
            {busy ? 'Encrypting…' : 'Save'}
          </Button>
          <Button
            variant="secondary"
            onClick={() =>
              void navigate(`/app/vault${existing ? `/${existing.id}` : ''}${search}`, {
                replace: true,
              })
            }
          >
            Cancel
          </Button>
        </div>
      </form>
      {conflict && (
        <ConflictDialog
          type={type}
          mine={conflict.mine}
          latest={conflict.latest}
          onClose={() => setConflict(null)}
          onMerge={(values) => {
            setConflict(null);
            const { id, revision, item } = conflict.latest;
            const merged = { id, base: revision, previous: item, values: toValues(item) };
            setStart(merged);
            void save(values, merged);
          }}
        />
      )}
    </>
  );
}

type InputProps = { field: Field; initial: string; autoFocus: boolean };

function FieldInput({ field, initial, autoFocus }: InputProps) {
  const { name, label, kind, required, maxLength, options, hint, canGenerate } = field;
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [shown, setShown] = useState(false);
  const hidden = kind === 'secret' || kind === 'secretText';
  const shared = {
    id,
    name,
    required,
    defaultValue: initial,
    autoFocus,
    'aria-describedby': hint && `${id}-hint`,
  };

  const [generating, setGenerating] = useState(false);
  const [score, setScore] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const rate = useCallback((password: string) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (!password) return setScore(null);
      checkStrength(password, '').then(
        (strength) => input.current?.value === password && setScore(strength.score),
        () => undefined, // offline: no meter
      );
    }, 250);
  }, []);
  useEffect(() => {
    if (canGenerate) rate(initial);
    return () => clearTimeout(timer.current);
  }, [canGenerate, initial, rate]);

  const use = (password: string) => {
    if (input.current) input.current.value = password;
    keep(password);
    rate(password);
    setShown(true);
    setGenerating(false);
  };

  const reveal = hidden && (
    <Button
      variant="secondary"
      aria-label={`${shown ? 'Hide' : 'Show'} ${label}`}
      onClick={() => setShown(!shown)}
    >
      {shown ? <EyeOff size={18} /> : <Eye size={18} />}
    </Button>
  );
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={LABEL}>
        {label}
        {required && <span aria-hidden="true"> *</span>}
      </label>
      {kind === 'select' ? (
        <select {...shared} className={INPUT}>
          <option value="">{name === 'folderId' ? 'No folder' : 'Choose…'}</option>
          {Object.entries(options ?? {}).map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
      ) : kind === 'totp' ? (
        <TotpInput {...shared} />
      ) : kind === 'multiline' || kind === 'lines' || kind === 'secretText' ? (
        <div className="flex items-start gap-2">
          <textarea
            {...shared}
            maxLength={maxLength ?? 10_000}
            rows={kind === 'lines' ? 2 : 4}
            spellCheck={kind === 'multiline' && name === 'notes'}
            className={`${INPUT} py-2.5 ${hidden ? 'font-mono text-sm' : ''} ${hidden && !shown ? 'masked' : ''}`}
          />
          {reveal}
        </div>
      ) : (
        <div className="flex gap-2">
          <input
            {...shared}
            ref={input}
            // Not type="password": the browser would offer to save it for this site and
            // could then fill it in on our own sign-in screen.
            type={kind === 'date' ? 'date' : 'text'}
            maxLength={maxLength ?? (kind === 'secret' ? 10_000 : 500)}
            onChange={canGenerate ? (event) => rate(event.target.value) : undefined}
            inputMode={kind === 'digits' ? 'numeric' : undefined}
            placeholder={kind === 'expiry' ? '04/2031' : undefined}
            spellCheck={false}
            autoCapitalize="none"
            autoCorrect="off"
            className={`${INPUT} ${hidden || kind === 'digits' ? 'font-mono' : ''} ${hidden && !shown ? 'masked' : ''}`}
          />
          {reveal}
          {canGenerate && (
            <Button variant="secondary" onClick={() => setGenerating(true)}>
              <WandSparkles aria-hidden="true" size={18} /> Generate
            </Button>
          )}
        </div>
      )}
      {canGenerate && score !== null && <StrengthMeter live score={score} />}
      {generating &&
        // Outside the form, so its buttons and fields are not part of it.
        createPortal(
          <Dialog title="Generate a password" onClose={() => setGenerating(false)}>
            <Generator>
              {(value) => (
                <div className="flex justify-end gap-3">
                  <Button variant="secondary" onClick={() => setGenerating(false)}>
                    Cancel
                  </Button>
                  <Button onClick={() => use(value)}>Use this one</Button>
                </div>
              )}
            </Generator>
          </Dialog>,
          document.body,
        )}
      {hint && (
        <p id={`${id}-hint`} className="text-[13px] leading-5 text-fg-secondary">
          {hint}
        </p>
      )}
    </div>
  );
}
