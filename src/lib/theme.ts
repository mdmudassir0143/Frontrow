// Light/dark for the extension's own pages (dashboard, popup). The choice is cached in localStorage
// so the page paints in the right theme before IndexedDB answers.
import { useEffect, useSyncExternalStore } from 'react';
import { saveSettings } from './settings';
import type { Settings } from './types';

type Pref = Settings['theme'];
const KEY = 'frontrow.theme';
const listeners = new Set<() => void>();
const media = () => matchMedia('(prefers-color-scheme: dark)');

export const readPref = (): Pref => {
  const v = localStorage.getItem(KEY);
  return v === 'light' || v === 'dark' ? v : 'auto';
};
export const resolve = (p: Pref): 'light' | 'dark' => (p === 'auto' ? (media().matches ? 'dark' : 'light') : p);

/** Call once at startup, before React renders. */
export function initTheme() {
  const apply = () => document.documentElement.setAttribute('data-theme', resolve(readPref()));
  apply();
  media().addEventListener('change', () => { apply(); listeners.forEach((l) => l()); });
  // Another extension page (popup ↔ dashboard) changed it.
  window.addEventListener('storage', (e) => { if (e.key === KEY) { apply(); listeners.forEach((l) => l()); } });
}

export function setTheme(p: Pref) {
  localStorage.setItem(KEY, p);
  document.documentElement.setAttribute('data-theme', resolve(p));
  listeners.forEach((l) => l());
  saveSettings({ theme: p }).catch(() => {}); // so the in-feed panel follows too
}

/** [current light/dark, preference, toggle, set preference] */
export function useTheme(settingsTheme?: Pref): ['light' | 'dark', Pref, () => void, (p: Pref) => void] {
  const pref = useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, readPref);
  // Settings changed elsewhere (e.g. from the in-feed panel): adopt it.
  useEffect(() => {
    if (settingsTheme && settingsTheme !== readPref()) setTheme(settingsTheme);
  }, [settingsTheme]);
  const now = resolve(pref);
  return [now, pref, () => setTheme(now === 'dark' ? 'light' : 'dark'), setTheme];
}
