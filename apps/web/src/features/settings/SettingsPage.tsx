import type { Prefs } from '@mcv/shared/vault';
import { type ReactNode, useState } from 'react';
import { CLIPBOARD_SECONDS } from '../../components/CopyButton.tsx';
import { SubNav } from '../../components/SubNav.tsx';
import { showToast } from '../../components/toast.tsx';
import { Choice, ErrorNote, Keys, SelectField } from '../../components/ui.tsx';
import { messageOf } from '../../lib/errors.ts';
import { usePrefs } from '../../lib/prefs.ts';
import { setTheme, THEMES, useTheme } from '../../lib/theme.ts';
import { ExportSection } from '../transfer/ExportSection.tsx';
import { ImportSection } from '../transfer/ImportSection.tsx';
import { changePrefs, useVault } from '../vault/store.ts';

const LINKS: [string, string][] = [
  ['/app/settings', 'General'],
  ['/app/settings/account', 'Account'],
  ['/app/settings/data', 'Import & export'],
];

export function SettingsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-10 p-5 sm:p-8">
      <header className="flex flex-col gap-4">
        <h1 className="heading-1">Settings</h1>
        <SubNav label="Settings" links={LINKS} />
      </header>
      {children}
    </div>
  );
}

const AUTO_LOCK = { 1: '1 minute', 5: '5 minutes', 15: '15 minutes', 30: '30 minutes' };
const HIDDEN_LOCK = { 0: 'At once', 60: 'After 1 minute', 300: 'After 5 minutes' };

const SHORTCUTS: [keys: string, text: string][] = [
  ['Ctrl K', 'Search everything, or run a command'],
  ['/', 'Search the list'],
  ['N', 'New item'],
  ['E', 'Edit the open item'],
  ['Esc', 'Close the open item'],
  ['↑ ↓', 'Move through the list'],
  ['Ctrl C', 'Copy the password of the selected row'],
  ['Ctrl B', 'Copy the username of the selected row'],
  ['L', 'Lock the vault'],
];

/** /app/settings */
export function GeneralSettings() {
  const theme = useTheme((state) => state.theme);
  const prefs = usePrefs();
  const readOnly = useVault((state) => state.tamper !== null);
  const [error, setError] = useState('');

  const change = async (part: Partial<Prefs>) => {
    setError('');
    try {
      await changePrefs(part);
      showToast('Saved');
    } catch (failure) {
      setError(messageOf(failure));
    }
  };

  return (
    <SettingsLayout>
      <section className="flex flex-col gap-4">
        <h2 className="heading-2">Appearance</h2>
        <Choice label="Theme" options={THEMES} value={theme} onChange={setTheme} />
        <p className="small text-fg-secondary">Saved on this device only.</p>
      </section>
      <section className="flex flex-col gap-4">
        <h2 className="heading-2">Locking</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <SelectField
            label="Lock when you are away for"
            options={AUTO_LOCK}
            value={prefs.autoLockMin}
            disabled={readOnly}
            onChange={(event) => void change({ autoLockMin: Number(event.target.value) })}
          />
          <SelectField
            label="Lock when the tab is in the background"
            options={HIDDEN_LOCK}
            value={prefs.hiddenLockSec}
            disabled={readOnly}
            onChange={(event) => void change({ hiddenLockSec: Number(event.target.value) })}
          />
          <SelectField
            label="Clear a copied secret after"
            options={CLIPBOARD_SECONDS}
            value={prefs.clipboardClearSec}
            disabled={readOnly}
            onChange={(event) => void change({ clipboardClearSec: Number(event.target.value) })}
          />
        </div>
        <ErrorNote>{error}</ErrorNote>
        <p className="small text-pretty text-fg-secondary">
          Saved in your vault, encrypted, for all your devices. The vault always locks when your
          device goes to sleep.
        </p>
      </section>
      <section className="flex flex-col gap-4 max-md:hidden">
        <h2 className="heading-2">Keyboard shortcuts</h2>
        <dl className="card divide-y divide-line">
          {SHORTCUTS.map(([keys, text]) => (
            <div key={keys} className="flex items-center justify-between gap-4 px-4 py-2.5">
              <dt className="text-fg-secondary">{text}</dt>
              <dd className="shrink-0">
                <Keys keys={keys} />
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </SettingsLayout>
  );
}

/** /app/settings/data */
export const DataSettings = () => (
  <SettingsLayout>
    <ImportSection />
    <ExportSection />
  </SettingsLayout>
);
