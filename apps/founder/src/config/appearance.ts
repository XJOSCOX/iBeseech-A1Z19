export const appearanceModes = ['system', 'light', 'dark'] as const;
export type Appearance = (typeof appearanceModes)[number];

export const appearanceStorageKey = 'ibeseech.founder.appearance';
export const sidebarStorageKey = 'ibeseech.founder.sidebar';

export function isAppearance(value: string): value is Appearance {
  return appearanceModes.some((mode) => mode === value);
}

export const appearanceBootstrap = `try {
  const mode = localStorage.getItem(${JSON.stringify(appearanceStorageKey)});
  if (${JSON.stringify(appearanceModes)}.includes(mode)) document.documentElement.dataset.appearance = mode;
} catch {}`;
