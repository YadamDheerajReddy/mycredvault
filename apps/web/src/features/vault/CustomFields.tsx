import type { CustomField } from '@mcv/shared/vault';
import { Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { Button, IconButton, INPUT, LABEL } from '../../components/ui.tsx';
import { TotpInput } from '../authenticator/TotpInput.tsx';

const KINDS: Record<CustomField['kind'], string> = {
  text: 'Text',
  hidden: 'Hidden',
  url: 'Website',
  date: 'Date',
  totp: 'One-time code',
};
const MOST = 50;

/** The owner's own fields. The form sees them as one hidden input with JSON. */
export function CustomFields({ name, initial }: { name: string; initial: string }) {
  const id = useId();
  const [fields, setFields] = useState(() => (initial ? JSON.parse(initial) : []) as CustomField[]);
  const change = (at: string, part: Partial<CustomField>) =>
    setFields(fields.map((field) => (field.id === at ? { ...field, ...part } : field)));

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className={`${LABEL} mb-1.5`}>Your own fields</legend>
      <input type="hidden" name={name} value={fields.length > 0 ? JSON.stringify(fields) : ''} />
      {fields.map((field, i) => {
        const { label, kind, value } = field;
        const shared = {
          value,
          'aria-label': `Value of field ${i + 1}`,
          onChange: (event: { target: { value: string } }) =>
            change(field.id, { value: event.target.value }),
        };
        return (
          <div key={field.id} className="card flex flex-col gap-3 p-3">
            <div className="flex gap-2">
              <input
                aria-label={`Name of field ${i + 1}`}
                placeholder="Name"
                value={label}
                maxLength={500}
                autoFocus={!label && !value && i === fields.length - 1 && !initial}
                onChange={(event) => change(field.id, { label: event.target.value })}
                className={INPUT}
              />
              <select
                id={`${id}-${field.id}`}
                aria-label={`Kind of field ${i + 1}`}
                value={kind}
                onChange={(event) =>
                  change(field.id, { kind: event.target.value as CustomField['kind'], value: '' })
                }
                className={`${INPUT} max-w-36`}
              >
                {Object.entries(KINDS).map(([key, text]) => (
                  <option key={key} value={key}>
                    {text}
                  </option>
                ))}
              </select>
              <IconButton
                label={`Remove field ${i + 1}`}
                onClick={() => setFields(fields.filter((each) => each.id !== field.id))}
              >
                <Trash2 aria-hidden="true" size={18} />
              </IconButton>
            </div>
            {kind === 'totp' ? (
              <TotpInput {...shared} />
            ) : (
              <input
                type={kind === 'date' ? 'date' : 'text'}
                placeholder={kind === 'date' ? undefined : 'Value'}
                maxLength={kind === 'url' ? 2000 : 10_000}
                autoComplete="off"
                spellCheck={false}
                autoCapitalize="none"
                autoCorrect="off"
                className={`${INPUT} ${kind === 'hidden' ? 'masked font-mono focus:[-webkit-text-security:none]' : ''}`}
                {...shared}
              />
            )}
          </div>
        );
      })}
      <Button
        variant="secondary"
        className="self-start"
        disabled={fields.length >= MOST}
        onClick={() =>
          setFields([...fields, { id: crypto.randomUUID(), label: '', kind: 'text', value: '' }])
        }
      >
        <Plus aria-hidden="true" size={18} /> Add a field
      </Button>
    </fieldset>
  );
}
