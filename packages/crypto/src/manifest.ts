import { fromB64url, toB64url, utf8 } from './bytes.ts';
import { CryptoError } from './errors.ts';
import { sodium } from './sodium.ts';

/** [item id, item revision, SHA-256 of the envelope] */
export type ManifestEntry = [id: string, revision: number, hash: string];
export type Manifest = { revision: number; items: ManifestEntry[] };
export type SignedManifest = { manifest: string; signature: string };
export type ManifestItem = { id: string; revision: number; envelopeHash: string };

export type TamperReason =
  'bad_signature' | 'bad_format' | 'rollback' | 'item_missing' | 'item_unexpected' | 'item_changed';

/** The server returned something the owner's devices did not sign. */
export class TamperError extends Error {
  readonly reason: TamperReason;

  constructor(reason: TamperReason) {
    super(`Vault integrity check failed: ${reason}`);
    this.name = 'TamperError';
    this.reason = reason;
  }
}

/** Code-unit order: the same on every device, unlike localeCompare. */
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** JSON with sorted keys and no whitespace, so equal data gives equal bytes. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (Number.isSafeInteger(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const fields = Object.entries(value)
      .sort(([a], [b]) => compare(a, b))
      .map(([key, field]) => `${JSON.stringify(key)}:${canonicalJson(field)}`);
    return `{${fields.join(',')}}`;
  }
  throw new CryptoError('BAD_FORMAT', 'Value has no canonical form.');
}

export function buildManifest(revision: number, items: ManifestItem[]): Manifest {
  const manifest: Manifest = {
    revision,
    items: items
      .map((item): ManifestEntry => [item.id, item.revision, item.envelopeHash])
      .sort(([a], [b]) => compare(a, b)),
  };
  if (!isManifest(manifest)) throw new CryptoError('BAD_FORMAT', 'Invalid manifest.');
  return manifest;
}

export function signManifest(secretKey: Uint8Array, manifest: Manifest): SignedManifest {
  const text = canonicalJson(manifest);
  const signature = sodium().crypto_sign_detached(utf8(text), secretKey);
  return { manifest: text, signature: toB64url(signature) };
}

/**
 * Checks everything the server returned against the signed manifest.
 * - `publicKey` must come from the unwrapped signing key, never from the server.
 * - `items[].envelopeHash` must be computed here from the received envelope.
 */
export function verifyManifest(
  publicKey: Uint8Array,
  signed: SignedManifest,
  items: ManifestItem[],
  lastSeenRevision: number,
): Manifest {
  if (!validSignature(publicKey, signed)) throw new TamperError('bad_signature');

  const manifest = JSON.parse(signed.manifest) as unknown;
  if (!isManifest(manifest) || canonicalJson(manifest) !== signed.manifest) {
    throw new TamperError('bad_format');
  }
  if (manifest.revision < lastSeenRevision) throw new TamperError('rollback');

  const received = new Map(items.map((item) => [item.id, item]));
  for (const [id, revision, hash] of manifest.items) {
    const item = received.get(id);
    if (!item) throw new TamperError('item_missing');
    if (item.revision !== revision || item.envelopeHash !== hash) {
      throw new TamperError('item_changed');
    }
  }
  if (items.length !== manifest.items.length) throw new TamperError('item_unexpected');
  return manifest;
}

function validSignature(publicKey: Uint8Array, { manifest, signature }: SignedManifest): boolean {
  try {
    return sodium().crypto_sign_verify_detached(fromB64url(signature), utf8(manifest), publicKey);
  } catch {
    return false; // malformed signature
  }
}

const isCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0;

function isManifest(value: unknown): value is Manifest {
  const m = value as Partial<Manifest> | null;
  if (typeof m !== 'object' || m === null || !isCount(m.revision) || !Array.isArray(m.items)) {
    return false;
  }
  let previous = '';
  return (m.items as unknown[]).every((entry) => {
    if (!Array.isArray(entry) || entry.length !== 3) return false;
    const [id, revision, hash] = entry as unknown[];
    if (typeof id !== 'string' || !isCount(revision) || typeof hash !== 'string') return false;
    const ascending = id > previous; // also rules out duplicates
    previous = id;
    return ascending;
  });
}
