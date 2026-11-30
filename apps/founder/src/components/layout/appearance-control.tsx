'use client';

import { useSyncExternalStore } from 'react';
import {
  appearanceModes,
  appearanceStorageKey,
  isAppearance,
} from '@/config/appearance';
import { text } from '@/config/copy';
import { Select } from '../ui/controls';

const appearanceEvent = 'ibeseech:appearance';

function subscribe(update: () => void) {
  window.addEventListener(appearanceEvent, update);
  return () => window.removeEventListener(appearanceEvent, update);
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
          if (!isAppearance(value)) return;
          document.documentElement.dataset.appearance = value;
          try {
            localStorage.setItem(appearanceStorageKey, value);
          } catch {
            /* The current document still updates. */
          }
          window.dispatchEvent(new Event(appearanceEvent));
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
