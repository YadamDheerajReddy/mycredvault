/** A passkey device in software, so the tests run real signatures end to end. */

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
const utf8 = (text: string) => new TextEncoder().encode(text);
const concat = (...parts: Uint8Array[]) => new Uint8Array(parts.flatMap((part) => [...part]));
const sha256 = async (data: Uint8Array) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(data)));

/** Just enough CBOR for a COSE key and an attestation object. */
type Cbor = number | string | Uint8Array | Map<number | string, Cbor>;
function cbor(value: Cbor): Uint8Array {
  const head = (major: number, n: number) => {
    const type = major << 5;
    if (n < 24) return new Uint8Array([type | n]);
    return new Uint8Array(n < 256 ? [type | 24, n] : [type | 25, n >> 8, n & 255]);
  };
  if (typeof value === 'number') return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (typeof value === 'string') return concat(head(3, utf8(value).length), utf8(value));
  if (value instanceof Uint8Array) return concat(head(2, value.length), value);
  return concat(head(5, value.size), ...[...value].flatMap(([k, v]) => [cbor(k), cbor(v)]));
}

/** WebCrypto signs as r || s, WebAuthn wants ASN.1 DER. */
function toDer(raw: Uint8Array): Uint8Array {
  const integer = (part: Uint8Array) => {
    const start = part.findIndex((byte) => byte !== 0);
    const trimmed = part.slice(start);
    const body = (trimmed[0] as number) > 127 ? concat(new Uint8Array(1), trimmed) : trimmed;
    return concat(new Uint8Array([2, body.length]), body);
  };
  const body = concat(integer(raw.slice(0, 32)), integer(raw.slice(32)));
  return concat(new Uint8Array([0x30, body.length]), body);
}

export class Authenticator {
  origin = 'http://localhost:8787';
  rpId = 'localhost';
  userVerified = true;
  counter = 0;
  readonly #id = crypto.getRandomValues(new Uint8Array(16));
  #keys: CryptoKeyPair | undefined;

  get id() {
    return b64url(this.#id);
  }

  async #authData(extra: Uint8Array = new Uint8Array(), attested = false) {
    const tail = new Uint8Array(5);
    tail[0] = 0x01 | (this.userVerified ? 0x04 : 0) | (attested ? 0x40 : 0);
    new DataView(tail.buffer).setUint32(1, this.counter);
    return concat(await sha256(utf8(this.rpId)), tail, extra);
  }

  #clientData(type: string, challenge: string) {
    return utf8(JSON.stringify({ type, challenge, origin: this.origin, crossOrigin: false }));
  }

  #credential(response: object) {
    return {
      id: this.id,
      rawId: this.id,
      type: 'public-key' as const,
      clientExtensionResults: {},
      response,
    };
  }

  async create({ challenge }: { challenge: string }) {
    this.#keys = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
      'sign',
      'verify',
    ])) as CryptoKeyPair;
    const exported = await crypto.subtle.exportKey('raw', this.#keys.publicKey);
    const raw = new Uint8Array(exported as ArrayBuffer);
    const cose = cbor(
      new Map<number, Cbor>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, raw.slice(1, 33)],
        [-3, raw.slice(33)],
      ]),
    );
    const attested = concat(new Uint8Array(16), new Uint8Array([0, 16]), this.#id, cose);
    const attestationObject = cbor(
      new Map<string, Cbor>([
        ['fmt', 'none'],
        ['attStmt', new Map()],
        ['authData', await this.#authData(attested, true)],
      ]),
    );
    return this.#credential({
      clientDataJSON: b64url(this.#clientData('webauthn.create', challenge)),
      attestationObject: b64url(attestationObject),
      transports: ['internal'],
    });
  }

  async get({ challenge }: { challenge: string }) {
    if (!this.#keys) throw new Error('create() first');
    this.counter++;
    const authData = await this.#authData();
    const clientData = this.#clientData('webauthn.get', challenge);
    const signature = await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      this.#keys.privateKey,
      concat(authData, await sha256(clientData)),
    );
    return this.#credential({
      clientDataJSON: b64url(clientData),
      authenticatorData: b64url(authData),
      signature: b64url(toDer(new Uint8Array(signature))),
    });
  }
}
