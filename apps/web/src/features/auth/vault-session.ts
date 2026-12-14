import type {
  Factor,
  PasskeyInfo,
  RecoveryStart,
  SessionInfo,
  UnlockResult,
} from '@mcv/shared/auth';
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
const RECOVERY_MS = 10 * 60_000;

type PasskeyCheck = { ticket: string; options: PublicKeyCredentialRequestOptionsJSON };
type PasskeyCreation = { ticket: string; options: PublicKeyCredentialCreationOptionsJSON };

let ring: KeyRing | undefined;
/** Set once the vault has been opened. Contains the crypto, so it is loaded late too. */
let vaultStore: typeof import('../vault/store.ts') | undefined;
let recoveryKey: Uint8Array | undefined;
let pendingLogin: { exportKey: Uint8Array; check: PasskeyCheck } | undefined;
let pendingPasskey: PasskeyCreation | undefined;
type Recovery = {
  ticket: string;
  ready?: {
    password: NewPasswordRecord;
    passkey: PasskeyCheck | PasskeyCreation;
    isNew: boolean;
  };
};
let pendingRecovery: Recovery | undefined;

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
  pendingRecovery = undefined;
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

/**
 * OPAQUE: proves the password without sending it. The proof is for one request to the
 * server. `finishLoginRequest` is null if the password is wrong: send it all the same, so
 * that the attempt gets logged.
 */
async function startProof(base: string, password: string, extra: object) {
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
  const proof = { ticket: start.ticket, finishLoginRequest: result?.finishLoginRequest ?? null };
  return { proof, exportKey: result?.exportKey };
}

/** Proves the password and returns the export key. */
async function provePassword<T>(base: string, password: string, extra: object) {
  const { proof, exportKey } = await startProof(base, password, extra);
  // For a wrong password the server replies with the same error as for an unknown email.
  const data = await api<T>(`${base}/finish`, proof);
  if (!exportKey) throw new ApiFailure('UNAUTHORIZED', 'Email or password is incorrect.');
  const { fromB64url } = await loadCrypto();
  return { data, exportKey: fromB64url(exportKey) };
}

type NewPasswordRecord = { registrationRecord: string; wrappedVkKek: string };

/** Registers a password for the open KeyRing. The items stay as they are. */
async function registerPassword<T extends { registrationResponse: string }>(
  password: string,
  start: (registrationRequest: string) => Promise<T>,
): Promise<{ record: NewPasswordRecord; started: T }> {
  const [opaque, { fromB64url }, keys] = await Promise.all([loadOpaque(), loadCrypto(), keyRing()]);
  const { clientRegistrationState, registrationRequest } = opaque.startRegistration({ password });
  const started = await start(registrationRequest);
  await paint();
  const { registrationRecord, exportKey } = opaque.finishRegistration({
    clientRegistrationState,
    registrationResponse: started.registrationResponse,
    password,
    keyStretching,
  });
  const wrappedVkKek = await keys.rewrapForPassword(fromB64url(exportKey));
  return { record: { registrationRecord, wrappedVkKek }, started };
}

/** Signs out every other device. This one stays open. */
export async function changePassword(current: string, next: string): Promise<void> {
  try {
    const { record } = await registerPassword(next, (registrationRequest) =>
      withStepUp(() =>
        api<{ registrationResponse: string }>('/auth/password/start', { registrationRequest }),
      ),
    );
    const { proof } = await startProof('/auth/unlock', current, {});
    await api('/auth/password/change', { ...proof, ...record });
  } catch (error) {
    if (!(error instanceof ApiFailure) || error.code !== 'UNAUTHORIZED') throw error;
    await keepAlive();
    throw new ApiFailure('UNAUTHORIZED', 'Your current password is incorrect.');
  }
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

/** Step 1 of 2. Afterwards call `finishSignIn`. Returns the ways to do that. */
export async function startSignIn(
  email: string,
  password: string,
  turnstileToken: string,
): Promise<Factor[]> {
  wipeAll();
  type Step = {
    preauthTicket: string;
    webauthnOptions: PublicKeyCredentialRequestOptionsJSON;
    factors: Factor[];
  };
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
  return data.factors;
}

const tooLate = () => new ApiFailure('UNAUTHORIZED', 'That took too long. Please start again.');

const CODE_ROUTES = { totp: '/auth/totp/verify', backup: '/auth/backup/verify' };
export type CodeFactor = keyof typeof CODE_ROUTES;

/**
 * Step 2 of 2, with a passkey or a typed code. Can be retried if the passkey prompt is
 * cancelled or the code is wrong.
 */
export async function finishSignIn(code?: { method: CodeFactor; text: string }): Promise<void> {
  if (!pendingLogin) throw tooLate();
  const { check, exportKey } = pendingLogin;
  const proof = code
    ? { code: code.text.replace(code.method === 'totp' ? /\s/g : /^\s+|\s+$/g, '') }
    : { assertion: await getPasskey(check.options) };
  const result = await api<UnlockResult>(
    code ? CODE_ROUTES[code.method] : '/auth/webauthn/auth/verify',
    { preauthTicket: check.ticket, deviceId: await deviceId(), ...proof },
  );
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

/** The Emergency Kit: one page, made on this device. */
export async function downloadRecoveryKit(): Promise<void> {
  const [{ emergencyKit }, { download }, groups] = await Promise.all([
    import('../../lib/pdf.ts'),
    import('../../lib/download.ts'),
    recoveryGroups(),
  ]);
  const email = useSession.getState().info?.user.email ?? '';
  download(emergencyKit(groups, email, location.origin), 'MyCredVault Emergency Kit.pdf');
}

/** Makes a new Recovery Key. The old one stops working. The app then shows the new one. */
export async function renewRecoveryKey(): Promise<void> {
  forget(recoveryKey);
  recoveryKey = undefined;
  await recoveryGroups();
  const { info } = useSession.getState();
  if (info) useSession.setState({ info: { ...info, recoveryKitConfirmed: false } });
}

/** Call once the owner has re-typed the requested groups correctly. */
export async function confirmRecoveryKey(): Promise<void> {
  await withStepUp(() => api('/auth/recovery-key/confirm', {}));
  forget(recoveryKey);
  recoveryKey = undefined;
  const { info } = useSession.getState();
  if (info) useSession.setState({ info: { ...info, recoveryKitConfirmed: true } });
}

// ---- Forgotten password ----------------------------------------------------

/** Step 1 of 3. Returns when the passkeys may be replaced, if the owner asked for that. */
export async function startRecovery(
  email: string,
  typedKey: string,
  turnstileToken: string,
): Promise<number | null> {
  wipeAll();
  const { CryptoError, deriveRecovery, parseRecoveryKey, toB64url, wipe } = await loadCrypto();
  let key: Uint8Array;
  try {
    key = parseRecoveryKey(typedKey);
  } catch (error) {
    // Written for the owner: they say what is wrong with the typed text.
    throw error instanceof CryptoError ? new ApiFailure('VALIDATION', error.message) : error;
  }
  try {
    const { kek, auth } = await deriveRecovery(key);
    const recoveryProof = toB64url(auth);
    wipe(kek, auth);
    const started = await api<RecoveryStart>('/auth/recovery/start', {
      email,
      recoveryProof,
      turnstileToken,
    });
    await (await keyRing()).unlockWithRecoveryKey(started.userId, key, started.keys).catch(() => {
      throw new ApiFailure('INTERNAL', 'The server returned keys that do not match your key.');
    });
    const recovery = { ticket: started.recoveryTicket };
    pendingRecovery = recovery;
    setTimeout(() => {
      if (pendingRecovery === recovery) wipeAll(); // walked away
    }, RECOVERY_MS);
    return started.passkeyResetAt;
  } finally {
    wipe(key);
  }
}

/** Asks for permission to replace the passkeys. Returns when that will be possible. */
export async function reportLostPasskeys(): Promise<number> {
  if (!pendingRecovery) throw tooLate();
  const { passkeyResetAt } = await api<{ passkeyResetAt: number }>('/auth/recovery/passkeys-lost', {
    recoveryTicket: pendingRecovery.ticket,
  });
  return passkeyResetAt;
}

/** Step 2 of 3: the new password. `isNew` registers a new passkey instead of using an old one. */
export async function prepareRecovery(password: string, isNew: boolean): Promise<void> {
  const recovery = pendingRecovery;
  if (!recovery) throw tooLate();
  type Start = { registrationResponse: string; passkey: PasskeyCheck | PasskeyCreation };
  const { record, started } = await registerPassword(password, (registrationRequest) =>
    api<Start>('/auth/recovery/password', {
      recoveryTicket: recovery.ticket,
      registrationRequest,
      newPasskey: isNew,
    }),
  );
  recovery.ready = { password: record, passkey: started.passkey, isNew };
}

/** Step 3 of 3. Can be retried if the passkey prompt is cancelled. Ends at the sign-in screen. */
export async function finishRecovery(): Promise<void> {
  if (!pendingRecovery?.ready) throw tooLate();
  const { ticket, ready } = pendingRecovery;
  const { startRegistration } = await loadWebAuthn();
  const passkey = ready.isNew
    ? await prompt(() =>
        startRegistration({ optionsJSON: (ready.passkey as PasskeyCreation).options }),
      )
    : await getPasskey(ready.passkey.options);
  await api('/auth/recovery/finish', {
    recoveryTicket: ticket,
    ...ready.password,
    passkeyTicket: ready.passkey.ticket,
    passkey,
  });
  becomeAnonymous('Your master password was changed. Sign in with the new one.');
}

// ---- Everything at once ----------------------------------------------------

/** Panic Lock: ends the session of every device, this one too. */
export async function panic(): Promise<void> {
  await withStepUp(() => api('/auth/panic', {}));
  tabs.postMessage('signed-out');
  becomeAnonymous('All devices have been signed out.');
}

/** Deletes the account and the vault on the server. There is no way back. */
export async function deleteAccount(): Promise<void> {
  await withStepUp(() => api('/auth/account/delete', {}));
  tabs.postMessage('signed-out');
  becomeAnonymous('Your vault and your account were deleted.');
}
