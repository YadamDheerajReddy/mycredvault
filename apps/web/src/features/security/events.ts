import type { AuditEvent } from '@mcv/shared/account';

type Detail = Record<string, string | number>;

const METHOD: Record<string, string> = {
  passkey: 'a passkey',
  totp: 'an authenticator code',
  backup: 'a backup code',
};
const FAILED: Record<string, string> = {
  password: 'Wrong master password',
  unfinished: 'A sign-in was started and not finished',
  code: 'Wrong code after the right password',
  key: 'Wrong Recovery Key',
};
const ENDED: Record<string, string> = {
  logout: 'Signed out',
  remote: 'A device was signed out from another one',
  unlock_attempts: 'Signed out after too many wrong passwords',
};
const TAMPER: Record<string, string> = {
  rollback: 'an older copy',
  item_missing: 'an item was missing',
  item_unexpected: 'there was an extra item',
  item_changed: 'an item was changed',
};

const TEXT: Record<string, string | ((detail: Detail) => string)> = {
  'auth.login.success': ({ method = '' }) => `Signed in with ${METHOD[method] ?? 'a passkey'}`,
  'auth.login.failed': ({ reason = '' }) => FAILED[reason] ?? 'A sign-in failed',
  'auth.lockout': 'Sign-in was blocked after too many attempts',
  'auth.new_device': ({ deviceLabel = 'unknown' }) => `First sign-in from a device: ${deviceLabel}`,
  'auth.stepup': 'Confirmed with a passkey',
  'auth.passkey_added': ({ name = '' }) => `Passkey added: ${name}`,
  'auth.passkey_removed': ({ name = '' }) => `Passkey removed: ${name}`,
  'auth.totp_enabled': 'Authenticator app turned on',
  'auth.totp_disabled': 'Authenticator app turned off',
  'auth.backup_codes_changed': 'New backup codes made',
  'auth.password_changed': 'Master password changed',
  'auth.recovery_key_changed': 'New Recovery Key made',
  'auth.recovery_started': 'A passkey reset was asked for with the Recovery Key',
  'auth.recovery_cancelled': 'The passkey reset was cancelled by a sign-in',
  'auth.recovery_used': 'Master password replaced with the Recovery Key',
  'session.revoked': ({ reason = '' }) => ENDED[reason] ?? 'A device was signed out',
  'session.panic': ({ count = 0 }) => `Panic Lock: signed out ${count} devices`,
  'vault.export': ({ format = '' }) =>
    format === 'mcv'
      ? 'Vault exported, encrypted'
      : `Vault exported without encryption (${format})`,
  'vault.import': ({ count = 0 }) => `Imported ${count} items`,
  'vault.tamper_detected': ({ reason = '' }) =>
    `The vault failed its integrity check: ${TAMPER[reason] ?? 'a wrong signature'}`,
  'settings.changed': ({ value = '' }) => `Email alerts turned ${value}`,
};

/** One line for the activity log. */
export function describe({ type, detail }: Pick<AuditEvent, 'type' | 'detail'>): string {
  const text = TEXT[type] ?? type;
  return typeof text === 'string' ? text : text(detail ?? {});
}
