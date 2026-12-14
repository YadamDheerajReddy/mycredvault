import { type Item, itemSchema, type ItemType } from '@mcv/shared/vault';
import { CreditCard, Globe, IdCard, KeyRound, type LucideIcon, StickyNote } from 'lucide-react';

/** What each kind of item looks like, and how it turns into a form and back. */

export type Field = {
  name: string;
  label: string;
  /**
   * secret: hidden until revealed. digits: a card number, also hidden.
   * lines: one value per line. expiry: MM/YYYY.
   */
  kind: 'text' | 'secret' | 'digits' | 'lines' | 'multiline' | 'date' | 'select' | 'expiry';
  required?: boolean;
  maxLength?: number;
  options?: Record<string, string>;
  hint?: string;
  canGenerate?: boolean;
};

const DOCUMENTS = {
  aadhaar: 'Aadhaar',
  pan: 'PAN',
  passport: 'Passport',
  dl: 'Driving licence',
  voter: 'Voter ID',
  other: 'Other',
};
const ENVIRONMENTS = { prod: 'Production', staging: 'Staging', dev: 'Development' };

type TypeInfo = {
  label: string;
  plural: string;
  icon: LucideIcon;
  /** Colours of the icon's tile. Logins have their own per site. */
  tile: string;
  fields: Field[];
};
export const TYPES: Record<ItemType, TypeInfo> = {
  login: {
    label: 'Login',
    plural: 'Logins',
    icon: Globe,
    tile: 'bg-accent/12 text-accent',
    fields: [
      { name: 'username', label: 'Username or email', kind: 'text' },
      { name: 'password', label: 'Password', kind: 'secret', canGenerate: true },
      { name: 'urls', label: 'Websites', kind: 'lines', hint: 'One address per line.' },
    ],
  },
  note: {
    label: 'Note',
    plural: 'Notes',
    icon: StickyNote,
    tile: 'bg-warn/12 text-warn',
    fields: [],
  },
  card: {
    label: 'Card',
    plural: 'Cards',
    icon: CreditCard,
    tile: 'bg-info/12 text-info',
    fields: [
      { name: 'holder', label: 'Name on card', kind: 'text' },
      { name: 'number', label: 'Card number', kind: 'digits', required: true },
      { name: 'expiry', label: 'Expiry (MM/YYYY)', kind: 'expiry', required: true },
      { name: 'cvv', label: 'CVV', kind: 'secret', maxLength: 4 },
      { name: 'pin', label: 'PIN', kind: 'secret', maxLength: 12 },
    ],
  },
  identity: {
    label: 'Identity',
    plural: 'Identities',
    icon: IdCard,
    tile: 'bg-violet/12 text-violet',
    fields: [
      { name: 'docKind', label: 'Document', kind: 'select', required: true, options: DOCUMENTS },
      { name: 'fullName', label: 'Full name', kind: 'text', required: true },
      { name: 'docNumber', label: 'Document number', kind: 'secret', required: true },
      { name: 'dob', label: 'Date of birth', kind: 'date' },
      { name: 'issuedOn', label: 'Issued on', kind: 'date' },
      { name: 'expiresOn', label: 'Expires on', kind: 'date' },
      { name: 'address', label: 'Address', kind: 'multiline', maxLength: 2000 },
    ],
  },
  apikey: {
    label: 'API key',
    plural: 'API keys',
    icon: KeyRound,
    tile: 'bg-glow/12 text-glow',
    fields: [
      { name: 'service', label: 'Service', kind: 'text', required: true },
      { name: 'key', label: 'Key', kind: 'secret', required: true },
      { name: 'secret', label: 'Secret', kind: 'secret' },
      { name: 'environment', label: 'Environment', kind: 'select', options: ENVIRONMENTS },
      { name: 'expiresOn', label: 'Expires on', kind: 'date' },
    ],
  },
};
export const ITEM_TYPES = Object.keys(TYPES) as ItemType[];
export const isItemType = (value: string | undefined): value is ItemType =>
  ITEM_TYPES.includes(value as ItemType);

const TITLE: Field = { name: 'title', label: 'Title', kind: 'text', required: true };
const NOTES: Field = { name: 'notes', label: 'Notes', kind: 'multiline', maxLength: 20_000 };
const FOLDER: Field = { name: 'folderId', label: 'Folder', kind: 'select' };
const TAGS: Field = { name: 'tags', label: 'Tags', kind: 'text', hint: 'Separated by commas.' };

/** Every field of the form, in order. */
export const formFields = (type: ItemType): Field[] => [
  TITLE,
  ...TYPES[type].fields,
  NOTES,
  FOLDER,
  TAGS,
];

/** A form: field names and plain text. */
export type Values = Record<string, string>;

export function toValues(item: Item): Values {
  const raw = item as Record<string, unknown>;
  const values: Values = {};
  for (const { name, kind } of formFields(item.type)) {
    const value = raw[name];
    if (kind === 'expiry' && item.type === 'card') {
      values[name] = `${String(item.expMonth).padStart(2, '0')}/${item.expYear}`;
    } else if (Array.isArray(value)) {
      values[name] = value.join(kind === 'lines' ? '\n' : ', ');
    } else {
      values[name] = typeof value === 'string' ? value : '';
    }
  }
  return values;
}

const list = (text: string, separator: string) => {
  const parts = text.split(separator).map((part) => part.trim());
  return [...new Set(parts.filter(Boolean))];
};

/** Throws an InvalidForm that names the field. Keeps everything the form does not show. */
export function fromValues(type: ItemType, values: Values, previous?: Item): Item {
  const now = Date.now();
  const item: Record<string, unknown> = {
    favorite: false,
    archived: false,
    customFields: [],
    attachments: [],
    createdAt: now,
    ...previous,
    schema: 1,
    type,
    updatedAt: now,
  };
  for (const { name, kind } of formFields(type)) {
    const text = values[name] ?? '';
    if (name === 'tags') item[name] = list(text, ',');
    else if (kind === 'lines') item[name] = list(text, '\n');
    else if (kind === 'digits') item[name] = text.replace(/[\s-]/g, '');
    else if (kind === 'expiry') {
      const [, month, year] = /^\s*(\d{1,2})\s*\/\s*(?:20)?(\d{2})\s*$/.exec(text) ?? [];
      item.expMonth = Number(month ?? 0); // 0 fails the check below
      item.expYear = 2000 + Number(year ?? 0);
    } else if (kind === 'secret' || kind === 'multiline') item[name] = text || undefined;
    else item[name] = text.trim() || undefined;
  }
  if (type === 'card') item.holder ??= '';
  if (type === 'login') {
    const old = previous?.type === 'login' ? previous : undefined;
    const changed = item.password !== old?.password;
    item.passwordUpdatedAt = changed ? now : old?.passwordUpdatedAt;
  }
  const result = itemSchema.safeParse(item);
  if (result.success) return result.data;
  throw new InvalidForm(type, String(result.error.issues[0]?.path[0]));
}

export class InvalidForm extends Error {
  constructor(type: ItemType, path: string) {
    const name = type === 'card' && path.startsWith('exp') ? 'expiry' : path;
    const label = formFields(type).find((field) => field.name === name)?.label;
    super(label ? `Check the field “${label}”.` : 'Check the form.');
    this.name = 'InvalidForm';
  }
}

/** The second line in the list. Never a secret. */
export function subtitle(item: Item): string {
  switch (item.type) {
    case 'login':
      return item.username || hostOf(item.urls[0] ?? '') || 'Login';
    case 'card':
      return `•••• ${item.number.slice(-4)}`;
    case 'identity':
      return DOCUMENTS[item.docKind];
    case 'apikey':
      return item.service;
    case 'note':
      return 'Note';
  }
}

/** What the owner most likely wants to copy, for the keyboard shortcuts and the palette. */
export function mainSecret(item: Item): string | undefined {
  switch (item.type) {
    case 'login':
      return item.password;
    case 'card':
      return item.number;
    case 'identity':
      return item.docNumber;
    case 'apikey':
      return item.key;
    case 'note':
      return undefined;
  }
}
export const usernameOf = (item: Item) => (item.type === 'login' ? item.username : undefined);

/** From the first digits. RuPay shares some ranges with other networks, so this is a guess. */
export function networkOf(number: string) {
  if (/^3[47]/.test(number)) return 'American Express';
  if (/^(60|65|81|82|508)/.test(number)) return 'RuPay';
  if (/^4/.test(number)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(number)) return 'Mastercard';
  return 'Card';
}

/** A link that is safe to open, or null. Only http and https, so never `javascript:`. */
export function safeUrl(text: string): string | null {
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    return /^https?:$/.test(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}
export function hostOf(text: string): string {
  const url = safeUrl(text);
  return url ? new URL(url).hostname.replace(/^www\./, '') : '';
}

/** The name of a type inside a sentence: "login", but "API key". */
export const nounOf = (type: ItemType): string =>
  TYPES[type].label.replace(/^[A-Z](?=[a-z])/, (letter) => letter.toLowerCase());
