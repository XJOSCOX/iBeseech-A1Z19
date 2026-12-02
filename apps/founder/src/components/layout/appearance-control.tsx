'use client';

import { useSyncExternalStore } from 'react';
import { Moon, Sun } from 'lucide-react';
import {
  type Appearance,
  appearanceModes,
  appearanceStorageKey,
  isAppearance,
} from '@/config/appearance';
import { text } from '@/config/copy';
import { Select } from '../ui/controls';

const appearanceEvent = 'ibeseech:appearance';
const darkPreference = '(prefers-color-scheme: dark)';

function subscribe(update: () => void) {
  const preference = window.matchMedia(darkPreference);
  window.addEventListener(appearanceEvent, update);
  preference.addEventListener('change', update);
  return () => {
    window.removeEventListener(appearanceEvent, update);
    preference.removeEventListener('change', update);
  };
}

function setAppearance(value: Appearance) {
  document.documentElement.dataset.appearance = value;
  try {
    localStorage.setItem(appearanceStorageKey, value);
  } catch {
    /* The current document still updates. */
  }
  window.dispatchEvent(new Event(appearanceEvent));
}

function isDark() {
  const appearance = readAppearance();
  return (
    appearance === 'dark' ||
    (appearance === 'system' && window.matchMedia(darkPreference).matches)
  );
}

export function ThemeSwitch() {
  const dark = useSyncExternalStore(subscribe, isDark, () => false);
  return (
    <button
      type="button"
      role="switch"
      aria-label="Dark theme"
      aria-checked={dark}
      title={dark ? 'Switch to light theme' : 'Switch to dark theme'}
      className="theme-switch"
      onClick={() => setAppearance(dark ? 'light' : 'dark')}
    >
      <span className="theme-switch-thumb" aria-hidden="true">
        {dark ? <Moon /> : <Sun />}
      </span>
    </button>
  );
}

function readAppearance() {
  const mode = document.documentElement.dataset.appearance ?? 'system';
  return isAppearance(mode) ? mode : 'system';
}

export function AppearanceControl({ id }: { id: string }) {
  const appearance = useSyncExternalStore(
    subscribe,
    readAppearance,
    () => 'system',
  );
  return (
    <label htmlFor={id} className="appearance-control">
      <span>{text.shell.appearance}</span>
      <Select
        id={id}
        value={appearance}
        onChange={(event) => {
          const value = event.currentTarget.value;
          if (isAppearance(value)) setAppearance(value);
        }}
      >
        {appearanceModes.map((mode) => (
          <option key={mode} value={mode}>
            {text.theme[mode]}
          </option>
        ))}
      </Select>
    </label>
  );
}
