import type { PasskeyInfo, SessionInfo, UnlockResult } from '@mcv/shared/auth';
import type { KeyRing } from '@mcv/crypto';
import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
import { api, ApiFailure } from '../../lib/api.ts';
import { clearClipboard } from '../../lib/clipboard.ts';
import { deviceId, remember } from '../../lib/local-store.ts';
import { type LockReason, useSession } from '../../lib/session.ts';

/**
 * Sign-up, sign-in, lock and unlock. Everything secret stays in the variables of
 * this module: screens call these functions and never receive a key.
 */

// Loaded on demand, so the first screen appears before the crypto arrives.
const loadCrypto = async () => {
  const crypto = await import('@mcv/crypto');
  await crypto.ready();
  return crypto;
};
const loadOpaque = async () => {
  const opaque = await import('@serenity-kit/opaque');
  await opaque.ready;
  return opaque.client;
};
const loadWebAuthn = () => import('@simplewebauthn/browser');

/** Starts the downloads early, while the owner is typing. */
export const preload = () =>
  void Promise.all([loadCrypto(), loadOpaque(), loadWebAuthn()]).catch(() => undefined);

// Argon2id settings for users.kdf_version = 1: 64 MiB, 3 passes, 4 lanes.
// Changing them would lock out every account created with the old ones.
const keyStretching = 'memory-constrained';

// How long a passkey step stays open. The server's ticket lasts as long.
const PASSKEY_STEP_MS = 2 * 60_000;

type PasskeyCheck = { ticket: string; options: PublicKeyCredentialRequestOptionsJSON };
type PasskeyCreation = { ticket: string; options: PublicKeyCredentialCreationOptionsJSON };

let ring: KeyRing | undefined;
/** Set once the vault has been opened. Contains the crypto, so it is loaded late too. */
let vaultStore: typeof import('../vault/store.ts') | undefined;
let recoveryKey: Uint8Array | undefined;
let pendingLogin: { exportKey: Uint8Array; check: PasskeyCheck } | undefined;
let pendingPasskey: PasskeyCreation | undefined;

async function keyRing(): Promise<KeyRing> {
  const { KeyRing } = await loadCrypto();
  return (ring ??= new KeyRing());
}

function forget(...buffers: (Uint8Array | undefined)[]) {
  for (const buffer of buffers) buffer?.fill(0);
}

/** Wipes every key, the decrypted vault and half-finished steps. */
function wipeAll(keepDraft = false) {
  vaultStore?.close(keepDraft); // first, because sealing a draft needs the keys
  ring?.wipe();
  void clearClipboard();
  forget(recoveryKey, pendingLogin?.exportKey);
  recoveryKey = undefined;
  pendingLogin = undefined;
  pendingPasskey = undefined;
}

// Argon2id blocks the page for a moment: let "Unlocking…" appear first.
const paint = () => new Promise((resolve) => setTimeout(resolve, 50));

// ---- Session state ---------------------------------------------------------

const tabs = new BroadcastChannel('mcv-session');
tabs.onmessage = () => becomeAnonymous(null);

function becomeAnonymous(notice: string | null) {
  wipeAll();
  useSession.setState({ phase: 'anonymous', info: null, notice });
}

async function becomeUnlocked(info: SessionInfo) {
  const [keys, store] = await Promise.all([keyRing(), import('../vault/store.ts')]);
  vaultStore = store;
  useSession.setState({ phase: 'unlocked', info });
  void store.open(keys, info.user.id);
}

const SESSION_ENDED = 'Your session has ended. Please sign in again.';

/** On page load. A reload always loses the keys, so a live session starts locked. */
export async function restore(): Promise<void> {
  const { session } = await api<{ session: SessionInfo | null }>('/auth/session');
  if (session) useSession.setState({ phase: 'locked', info: session, lockReason: 'reload' });
  else becomeAnonymous(null);
}

/** Tells the server the owner is still here. Signs out if the session is gone. */
export async function keepAlive(): Promise<void> {
  try {
    const { session } = await api<{ session: SessionInfo | null }>('/auth/session');
    if (!session) becomeAnonymous(SESSION_ENDED);
  } catch {
    // Offline: the next check will tell.
  }
}

export function lock(reason: LockReason): void {
  if (useSession.getState().phase !== 'unlocked') return;
  wipeAll(true);
  useSession.setState({ phase: 'locked', lockReason: reason });
}

export async function signOut(): Promise<void> {
  wipeAll();
  // If this fails the server session still ends by itself after 15 minutes.
  await api('/auth/logout', {}).catch(() => undefined);
  tabs.postMessage('signed-out');
  becomeAnonymous(null);
}

// ---- Password --------------------------------------------------------------

/** OPAQUE: proves the password without sending it. Returns the export key. */
async function provePassword<T>(base: string, password: string, extra: object) {
  const opaque = await loadOpaque();
  const { clientLoginState, startLoginRequest } = opaque.startLogin({ password });
  const start = await api<{ loginResponse: string; ticket: string }>(`${base}/start`, {
    startLoginRequest,
    ...extra,
  });
  await paint();
  const result = opaque.finishLogin({
    clientLoginState,
    loginResponse: start.loginResponse,
    password,
    keyStretching,
  });
  // A wrong password shows up here, in the browser. Report it so it gets logged;
  // the server replies with the same error as for an unknown email.
  const data = await api<T>(`${base}/finish`, {
    ticket: start.ticket,
    finishLoginRequest: result?.finishLoginRequest ?? null,
  });
  if (!result) throw new ApiFailure('UNAUTHORIZED', 'Email or password is incorrect.');
  const { fromB64url } = await loadCrypto();
  return { data, exportKey: fromB64url(result.exportKey) };
}

// ---- Passkeys --------------------------------------------------------------

export class PasskeyCancelled extends Error {
  constructor() {
    super('Passkey check was cancelled.');
    this.name = 'PasskeyCancelled';
  }
}

/** The browser reports "cancelled", "timed out" and "no passkey" the same way. */
async function prompt<T>(ask: () => Promise<T>): Promise<T> {
  try {
    return await ask();
  } catch (error) {
    if ((error as Error).name === 'InvalidStateError') {
      throw new ApiFailure(
        'CONFLICT',
        'That device already has a passkey for your vault. Use a different one.',
      );
    }
    throw new PasskeyCancelled();
  }
}

async function getPasskey(options: PublicKeyCredentialRequestOptionsJSON) {
  const { startAuthentication } = await loadWebAuthn();
  return prompt(() => startAuthentication({ optionsJSON: options }));
}

async function stepUp(): Promise<void> {
  const { ticket, options } = await api<PasskeyCheck>('/auth/stepup/options', {});
  const assertion = await getPasskey(options);
  try {
    await api('/auth/stepup', { ticket, assertion });
  } catch (error) {
    // Not "unauthorized": the unlock screen would blame the password.
    if (!(error instanceof ApiFailure) || error.code !== 'UNAUTHORIZED') throw error;
    throw new ApiFailure('STEPUP_REQUIRED', error.message);
  }
}

/** Runs an action, and confirms with a passkey first if the server asks for it. */
export async function withStepUp<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (!(error instanceof ApiFailure) || error.code !== 'STEPUP_REQUIRED') throw error;
    await stepUp();
    return action();
  }
}

// ---- Sign in ---------------------------------------------------------------

/** Step 1 of 2. Afterwards call `finishSignIn`. */
export async function startSignIn(email: string, password: string, turnstileToken: string) {
  wipeAll();
  type Step = { preauthTicket: string; webauthnOptions: PublicKeyCredentialRequestOptionsJSON };
  const { data, exportKey } = await provePassword<Step>('/auth/login', password, {
    email,
    turnstileToken,
  });
  const login = {
    exportKey,
    check: { ticket: data.preauthTicket, options: data.webauthnOptions },
  };
  pendingLogin = login;
  setTimeout(() => {
    if (pendingLogin === login) wipeAll(); // walked away
  }, PASSKEY_STEP_MS);
}

/** Step 2 of 2. Can be retried if the passkey prompt is cancelled. */
export async function finishSignIn(): Promise<void> {
  if (!pendingLogin)
    throw new ApiFailure('UNAUTHORIZED', 'That took too long. Please sign in again.');
  const { check, exportKey } = pendingLogin;
  const assertion = await getPasskey(check.options);
  const result = await api<UnlockResult>('/auth/webauthn/auth/verify', {
    preauthTicket: check.ticket,
    deviceId: await deviceId(),
    assertion,
  });
  pendingLogin = undefined;
  await openVault(result, exportKey);
  await remember('email', result.user.email);
}

/** Unwraps the keys. Fails if the server returned keys that are not the owner's. */
async function openVault({ keys, ...info }: UnlockResult, exportKey: Uint8Array) {
  try {
    await (await keyRing()).unlock(info.user.id, exportKey, keys);
  } catch {
    await signOut();
    throw new ApiFailure(
      'INTERNAL',
      'The server returned keys that do not match your password. Your vault was not opened.',
    );
  }
  await becomeUnlocked(info);
}

// ---- Unlock ----------------------------------------------------------------

export async function unlock(password: string): Promise<void> {
  const { lockReason } = useSession.getState();
  try {
    if (lockReason === 'sleep') await stepUp();
    const { data, exportKey } = await withStepUp(() =>
      provePassword<UnlockResult>('/auth/unlock', password, {}),
    );
    await openVault(data, exportKey);
  } catch (error) {
    if (!(error instanceof ApiFailure) || error.code !== 'UNAUTHORIZED') throw error;
    // Either the password is wrong or the session has ended.
    await keepAlive();
    throw new ApiFailure('UNAUTHORIZED', 'That password is incorrect.');
  }
}

// ---- Setup -----------------------------------------------------------------

/** Creates the account and its keys. Afterwards call `addPasskey`. */
export async function signUp(input: {
  setupToken: string;
  email: string;
  password: string;
  turnstileToken: string;
}): Promise<void> {
  wipeAll();
  const { password, ...rest } = input;
  const [opaque, { fromB64url }, keys] = await Promise.all([loadOpaque(), loadCrypto(), keyRing()]);
  const { clientRegistrationState, registrationRequest } = opaque.startRegistration({ password });
  const start = await api<{ registrationResponse: string; userId: string; ticket: string }>(
    '/setup/register/start',
    { ...rest, registrationRequest },
  );
  await paint();
  const { registrationRecord, exportKey } = opaque.finishRegistration({
    clientRegistrationState,
    registrationResponse: start.registrationResponse,
    password,
    keyStretching,
  });
  const created = await keys.create(start.userId, fromB64url(exportKey));
  recoveryKey = created.recoveryKey;
  const { passkey, ...info } = await api<SessionInfo & { passkey: PasskeyCreation }>(
    '/setup/register/finish',
    { ticket: start.ticket, registrationRecord, ...created.keys },
  );
  pendingPasskey = passkey;
  useSession.setState({ info });
}

export const listPasskeys = async () =>
  (await api<{ passkeys: PasskeyInfo[] }>('/auth/passkeys')).passkeys;

/** Creates a passkey and returns its name. The first one activates the account. */
export async function addPasskey(givenName?: string): Promise<string> {
  const isFirst = pendingPasskey !== undefined;
  const { ticket, options } =
    pendingPasskey ??
    (await withStepUp(() => api<PasskeyCreation>('/auth/webauthn/register/options', {})));
  const { startRegistration } = await loadWebAuthn();
  const attestation = await prompt(() => startRegistration({ optionsJSON: options }));
  const { name } = await api<{ name: string }>('/auth/webauthn/register/verify', {
    ticket,
    deviceId: await deviceId(),
    attestation,
    ...(givenName && { name: givenName }),
  });
  if (isFirst) {
    pendingPasskey = undefined;
    const { info } = useSession.getState();
    if (info) {
      await becomeUnlocked(info);
      await remember('email', info.user.email);
    }
  }
  return name;
}

// ---- Recovery Key ----------------------------------------------------------

// The key is written straight into the page and never becomes React state.
let preparing: Promise<string[]> | undefined;

async function recoveryGroups(): Promise<string[]> {
  const { recoveryKeyGroups } = await loadCrypto();
  if (!recoveryKey) {
    // The page was closed before the first key was saved. That key is gone: make another.
    const { recoveryKey: fresh, ...keys } = await (await keyRing()).rotateRecoveryKey();
    await withStepUp(() => api('/auth/recovery-key', keys));
    recoveryKey = fresh;
  }
  return recoveryKeyGroups(recoveryKey);
}

/** Writes the 13 groups into 13 elements. Makes a new key only if the first was lost. */
export async function showRecoveryKey(cells: ArrayLike<Element>): Promise<void> {
  preparing ??= recoveryGroups().finally(() => (preparing = undefined));
  const groups = await preparing;
  groups.forEach((group, i) => {
    const cell = cells[i];
    if (cell) cell.textContent = group;
  });
}

export async function copyRecoveryKey(): Promise<void> {
  await navigator.clipboard.writeText((await recoveryGroups()).join(' '));
}

/** Checks one re-typed group. `index` starts at 0. Forgives the usual look-alikes. */
export async function matchesRecoveryGroup(index: number, typed: string): Promise<boolean> {
  const clean = typed.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return (await recoveryGroups())[index] === clean;
}

/** Call once the owner has re-typed the requested groups correctly. */
export async function confirmRecoveryKey(): Promise<void> {
  await withStepUp(() => api('/auth/recovery-key/confirm', {}));
  forget(recoveryKey);
  recoveryKey = undefined;
  const { info } = useSession.getState();
  if (info) useSession.setState({ info: { ...info, recoveryKitConfirmed: true } });
}
