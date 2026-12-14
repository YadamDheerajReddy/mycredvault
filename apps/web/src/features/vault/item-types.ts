import { type CustomField, type Item, itemSchema, type ItemType } from '@mcv/shared/vault';
import {
  CreditCard,
  FileText,
  Globe,
  IdCard,
  KeyRound,
  Landmark,
  type LucideIcon,
  ScrollText,
  StickyNote,
  Terminal,
  Wifi,
} from 'lucide-react';
import { parseTotp } from '../authenticator/totp.ts';

/** What each kind of item looks like, and how it turns into a form and back. */

export type Field = {
  name: string;
  label: string;
  /**
   * secret: hidden until revealed. secretText: the same, with line breaks. digits: a card
   * number, also hidden. lines: one web address per line. expiry: MM/YYYY. totp: the seed of
   * one-time codes. custom: the owner's own fields, as JSON.
   */
  kind:
    | 'text'
    | 'secret'
    | 'secretText'
    | 'digits'
    | 'lines'
    | 'multiline'
    | 'date'
    | 'select'
    | 'expiry'
    | 'totp'
    | 'custom';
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
const SECURITY = { wpa3: 'WPA3', wpa2: 'WPA2', wep: 'WEP', open: 'None' };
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
      {
        name: 'totp',
        label: 'One-time code',
        kind: 'totp',
        hint: 'The site’s QR code, or the setup key shown next to it.',
      },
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
  bank: {
    label: 'Bank account',
    plural: 'Bank accounts',
    icon: Landmark,
    tile: 'bg-accent/12 text-accent',
    fields: [
      { name: 'bankName', label: 'Bank', kind: 'text', required: true },
      { name: 'accountHolder', label: 'Account holder', kind: 'text' },
      {
        name: 'accountNumber',
        label: 'Account number',
        kind: 'secret',
        required: true,
        maxLength: 50,
      },
      { name: 'ifsc', label: 'IFSC', kind: 'text', maxLength: 20 },
      { name: 'upiId', label: 'UPI ID', kind: 'text' },
      { name: 'netbankingId', label: 'Net banking ID', kind: 'text' },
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
  ssh: {
    label: 'SSH key',
    plural: 'SSH keys',
    icon: Terminal,
    tile: 'bg-violet/12 text-violet',
    fields: [
      { name: 'host', label: 'Host', kind: 'text' },
      { name: 'privateKey', label: 'Private key', kind: 'secretText', required: true },
      { name: 'passphrase', label: 'Passphrase', kind: 'secret' },
      { name: 'publicKey', label: 'Public key', kind: 'multiline', maxLength: 10_000 },
    ],
  },
  wifi: {
    label: 'Wi-Fi',
    plural: 'Wi-Fi networks',
    icon: Wifi,
    tile: 'bg-info/12 text-info',
    fields: [
      { name: 'ssid', label: 'Network name', kind: 'text', required: true },
      { name: 'password', label: 'Password', kind: 'secret', canGenerate: true },
      { name: 'security', label: 'Encryption', kind: 'select', options: SECURITY },
    ],
  },
  license: {
    label: 'Licence',
    plural: 'Licences',
    icon: ScrollText,
    tile: 'bg-warn/12 text-warn',
    fields: [
      { name: 'product', label: 'Product', kind: 'text', required: true },
      { name: 'licenseKey', label: 'Licence key', kind: 'secret', required: true },
      { name: 'email', label: 'Registered email', kind: 'text' },
    ],
  },
  document: {
    label: 'Document',
    plural: 'Documents',
    icon: FileText,
    tile: 'bg-glow/12 text-glow',
    fields: [],
  },
};
export const ITEM_TYPES = Object.keys(TYPES) as ItemType[];
export const isItemType = (value: string | undefined): value is ItemType =>
  ITEM_TYPES.includes(value as ItemType);

const TITLE: Field = { name: 'title', label: 'Title', kind: 'text', required: true };
const NOTES: Field = { name: 'notes', label: 'Notes', kind: 'multiline', maxLength: 20_000 };
const CUSTOM: Field = { name: 'customFields', label: 'Your own fields', kind: 'custom' };
const FOLDER: Field = { name: 'folderId', label: 'Folder', kind: 'select' };
const TAGS: Field = { name: 'tags', label: 'Tags', kind: 'text', hint: 'Separated by commas.' };

/** Every field of the form, in order. */
export const formFields = (type: ItemType): Field[] => [
  TITLE,
  ...TYPES[type].fields,
  NOTES,
  CUSTOM,
  FOLDER,
  TAGS,
];

const CUSTOM_KINDS = {
  text: 'text',
  hidden: 'secret',
  url: 'lines',
  date: 'date',
  totp: 'totp',
} as const satisfies Record<CustomField['kind'], Field['kind']>;

/** What the item's page shows: every field with a value, the owner's own ones too. */
export function shownFields(item: Item): { field: Field; value: string }[] {
  const values = toValues(item);
  const own = formFields(item.type)
    .filter(({ name }) => !['title', 'folderId', 'tags', 'customFields'].includes(name))
    .map((field) => ({ field, value: values[field.name] ?? '' }));
  const custom = item.customFields.map(({ id, label, kind, value }) => ({
    field: { name: id, label: label || 'Untitled', kind: CUSTOM_KINDS[kind] },
    value,
  }));
  return [...own, ...custom].filter(({ value }) => value);
}

/** A form: field names and plain text. */
export type Values = Record<string, string>;

export function toValues(item: Item): Values {
  const raw = item as Record<string, unknown>;
  const values: Values = {};
  for (const { name, kind } of formFields(item.type)) {
    const value = raw[name];
    if (kind === 'expiry' && item.type === 'card') {
      values[name] = `${String(item.expMonth).padStart(2, '0')}/${item.expYear}`;
    } else if (kind === 'custom') {
      values[name] = item.customFields.length > 0 ? JSON.stringify(item.customFields) : '';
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

/** One-time codes are stored as an otpauth:// address, whatever was typed. */
function totpUri(text: string, fail: () => Error): string | undefined {
  if (!text.trim()) return undefined;
  const uri = parseTotp(text);
  if (!uri) throw fail();
  return uri;
}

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
    } else if (kind === 'totp') {
      item[name] = totpUri(text, () => new InvalidForm(type, name));
    } else if (kind === 'custom') {
      const fields = (text ? JSON.parse(text) : []) as CustomField[];
      item[name] = fields
        .filter(({ label, value }) => label.trim() || value)
        .map((field) => ({
          ...field,
          label: field.label.trim(),
          value:
            field.kind === 'totp'
              ? (totpUri(field.value, () => new InvalidForm(type, name, field.label)) ?? '')
              : field.value,
        }));
    } else if (kind === 'secret' || kind === 'secretText' || kind === 'multiline') {
      item[name] = text || undefined;
    } else item[name] = text.trim() || undefined;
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
  constructor(type: ItemType, path: string, custom?: string) {
    const name = type === 'card' && path.startsWith('exp') ? 'expiry' : path;
    const label = custom || formFields(type).find((field) => field.name === name)?.label;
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
    case 'bank':
      return item.bankName;
    case 'apikey':
      return item.service;
    case 'ssh':
      return item.host || 'SSH key';
    case 'wifi':
      return item.ssid;
    case 'license':
      return item.product;
    case 'note':
    case 'document':
      return TYPES[item.type].label;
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
    case 'bank':
      return item.accountNumber;
    case 'apikey':
      return item.key;
    case 'ssh':
      return item.privateKey;
    case 'wifi':
      return item.password;
    case 'license':
      return item.licenseKey;
    case 'note':
    case 'document':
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
  TYPES[type].label.replace(/^[A-Z](?=[a-z]+( |$))/, (letter) => letter.toLowerCase());
