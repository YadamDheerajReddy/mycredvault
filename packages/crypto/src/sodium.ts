type Sodium = (typeof import('libsodium-wrappers-sumo'))['default'];

let instance: Sodium | undefined;
let loading: Promise<void> | undefined;

/** Loads the libsodium WASM once. Await this before using anything else here. */
export function ready(): Promise<void> {
  loading ??= import('libsodium-wrappers-sumo').then(async ({ default: sodium }) => {
    await sodium.ready;
    instance = sodium;
  });
  return loading;
}

export function sodium(): Sodium {
  if (!instance) throw new Error('Call ready() before using the crypto package.');
  return instance;
}
