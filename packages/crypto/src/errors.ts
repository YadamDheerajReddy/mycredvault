export type CryptoErrorCode =
  /** Wrong key, or the data was changed. The two cannot be told apart. */
  | 'DECRYPT_FAILED'
  /** The data is not in a format this version understands. */
  | 'BAD_FORMAT'
  /** A mistyped Recovery Key. */
  | 'BAD_CHECKSUM'
  /** The keyring holds no keys. */
  | 'LOCKED';

/** Messages never include key material or plaintext. */
export class CryptoError extends Error {
  readonly code: CryptoErrorCode;

  constructor(code: CryptoErrorCode, message: string) {
    super(message);
    this.name = 'CryptoError';
    this.code = code;
  }
}
