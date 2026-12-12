import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/db';
import { DEFAULT_SETTINGS, saveSettings } from '@/lib/settings';
import { aiStatus, type AIStatus } from '@/lib/ai';
import type { Settings } from '@/lib/types';

export function useSettings(): [Settings, (patch: Partial<Settings>) => Promise<Settings>, boolean] {
  const row = useLiveQuery(() => db.kv.get('settings'), [], null);
  const loaded = row !== null;
  const saved = (row?.value as Partial<Settings>) || {};
  const settings = { ...DEFAULT_SETTINGS, ...saved, weights: { ...DEFAULT_SETTINGS.weights, ...(saved.weights || {}) } };
  return [settings, saveSettings, loaded];
}

export function useKV<T>(key: string, fallback: T): T {
  return useLiveQuery(async () => ((await db.kv.get(key))?.value as T) ?? fallback, [key], fallback);
}

export function useAIStatus(settings: Settings) {
  const [status, setStatus] = useState<AIStatus | null>(null);
  const refresh = useCallback(() => {
    aiStatus(settings).then(setStatus);
  }, [settings.provider, settings.ollamaUrl, settings.chatModel, settings.preferredModel, settings.geminiKey, settings.geminiModel]);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 20_000);
    return () => clearInterval(t);
  }, [refresh]);
  return { status, refresh };
}

export type Route = 'today' | 'brand' | 'conversations' | 'trends' | 'memory' | 'settings' | 'welcome';
const ROUTES: Route[] = ['today', 'brand', 'conversations', 'trends', 'memory', 'settings', 'welcome'];

function readHash(): Route {
  const h = location.hash.replace('#', '') as Route;
  return ROUTES.includes(h) ? h : 'today';
}

export function useRoute(): [Route, (r: Route) => void] {
  const route = useSyncExternalStore(
    (cb) => { window.addEventListener('hashchange', cb); return () => window.removeEventListener('hashchange', cb); },
    readHash,
  );
  return [route, (r) => { location.hash = r; }];
}

/** Async action helper with loading + error state. */
export function useAction<A extends unknown[], R>(fn: (...a: A) => Promise<R>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; help?: string } | null>(null);
  const run = useCallback(async (...a: A): Promise<R | undefined> => {
    setBusy(true);
    setError(null);
    try {
      return await fn(...a);
    } catch (e: any) {
      setError({ message: e?.message || String(e), help: e?.help });
      return undefined;
    } finally {
      setBusy(false);
    }
  }, [fn]);
  return { run, busy, error, setError };
}

export function timeAgo(t: number | null | undefined, now = Date.now()): string {
  if (!t) return '—';
  const s = Math.max(0, (now - t) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

// ----- which network the dashboard is showing (remembered between visits) -----
type Net = 'linkedin' | 'x';
const NET_KEY = 'frontrow.platform';
const netListeners = new Set<() => void>();
const readNet = (): Net => (localStorage.getItem(NET_KEY) === 'x' ? 'x' : 'linkedin');

export function usePlatform(): [Net, (p: Net) => void] {
  const p = useSyncExternalStore((cb) => { netListeners.add(cb); return () => netListeners.delete(cb); }, readNet);
  return [p, (next) => { localStorage.setItem(NET_KEY, next); netListeners.forEach((l) => l()); }];
}
