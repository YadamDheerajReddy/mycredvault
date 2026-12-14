import type { CustomField, ItemType } from '@mcv/shared/vault';
import { useState } from 'react';
import { Dialog } from '../../components/Dialog.tsx';
import { Button } from '../../components/ui.tsx';
import { type Field, formFields, toValues, type Values } from './item-types.ts';
import { useVault, type VaultItem } from './store.ts';

/** Two devices edited the same item. The owner picks a version of each field. */
export function ConflictDialog({
  type,
  mine,
  latest,
  onMerge,
  onClose,
}: {
  type: ItemType;
  mine: Values;
  latest: VaultItem;
  onMerge: (values: Values) => void;
  onClose: () => void;
}) {
  const theirs = toValues(latest.item);
  const different = formFields(type).filter(({ name }) => (mine[name] ?? '') !== theirs[name]);
  const [shown, setShown] = useState(false);
  const hasSecrets = different.some(isSecret);

  return (
    <Dialog title="This item was changed on another device" onClose={onClose}>
      <p className="text-pretty text-fg-secondary">
        Choose which version of each field to keep. Nothing is overwritten until you save.
      </p>
      <form
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          const picks = new FormData(event.currentTarget);
          const merged = { ...mine };
          for (const { name } of different) {
            if (picks.get(name) === 'theirs') merged[name] = theirs[name] ?? '';
          }
          onMerge(merged);
        }}
      >
        {different.map((field) => (
          <fieldset key={field.name} className="flex flex-col gap-2">
            <legend className="mb-2 text-[13px] leading-5 font-medium text-fg-secondary">
              {field.label}
            </legend>
            <Choice
              field={field}
              pick="mine"
              label="Yours"
              value={mine[field.name]}
              shown={shown}
            />
            <Choice
              field={field}
              pick="theirs"
              label="Latest"
              value={theirs[field.name]}
              shown={shown}
            />
          </fieldset>
        ))}
        {different.length === 0 && <p>The two versions have the same content.</p>}
        <div className="flex flex-wrap justify-end gap-3">
          {hasSecrets && (
            <Button variant="ghost" className="mr-auto" onClick={() => setShown(!shown)}>
              {shown ? 'Hide secrets' : 'Show secrets'}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            Back to editing
          </Button>
          <Button type="submit">Save merged</Button>
        </div>
      </form>
    </Dialog>
  );
}

const SECRET = new Set<Field['kind']>(['secret', 'secretText', 'digits', 'totp', 'custom']);
const isSecret = ({ kind }: Field) => SECRET.has(kind);
const customText = (json: string | undefined) =>
  json &&
  (JSON.parse(json) as CustomField[]).map(({ label, value }) => `${label}: ${value}`).join('\n');

type ChoiceProps = {
  field: Field;
  pick: 'mine' | 'theirs';
  label: string;
  value: string | undefined;
  shown: boolean;
};

function Choice({ field, pick, label, value, shown }: ChoiceProps) {
  const folders = useVault((state) => state.folders);
  const text =
    field.name === 'folderId'
      ? folders.find(({ id }) => id === value)?.name
      : field.kind === 'custom'
        ? customText(value)
        : (field.options?.[value ?? ''] ?? value);
  return (
    <label className="flex min-h-11 items-center gap-3 rounded-lg border border-line px-3 py-2 has-checked:border-accent">
      <input
        type="radio"
        name={field.name}
        value={pick}
        defaultChecked={pick === 'mine'}
        className="accent-accent"
      />
      <span className="w-12 shrink-0 text-[13px] text-fg-secondary">{label}</span>
      <span className="min-w-0 break-words whitespace-pre-wrap">
        {!text ? (
          <em className="text-fg-secondary">Empty</em>
        ) : isSecret(field) && !shown ? (
          '••••••••'
        ) : (
          text
        )}
      </span>
    </label>
  );
}
