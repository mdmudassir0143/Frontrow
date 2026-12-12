import { useEffect } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Sun, MessagesSquare, TrendingUp, Brain, SlidersHorizontal, Circle, Fingerprint } from 'lucide-react';
import { useAIStatus, useRoute, useSettings, type Route } from './hooks';
import { ToastProvider, Toggle, cx } from './ui';
import { Today } from './Today';
import { Conversations } from './Conversations';
import { Trends } from './Trends';
import { Memory } from './Memory';
import { Brand } from './Brand';
import { SettingsView } from './Settings';
import { Welcome } from './Welcome';
import { PlatformTabs } from './PlatformTabs';
import { ThemeToggle } from '@/components/ThemeToggle';
import { kvGet, kvSet } from '@/lib/db';
import { Logo } from '@/components/Logo';
import type { AIStatus } from '@/lib/ai';

const NAV: { id: Route; label: string; icon: typeof Sun; key: string }[] = [
  { id: 'today', label: 'Today', icon: Sun, key: '1' },
  { id: 'brand', label: 'Brand', icon: Fingerprint, key: '2' },
  { id: 'conversations', label: 'Conversations', icon: MessagesSquare, key: '3' },
  { id: 'trends', label: 'Trends', icon: TrendingUp, key: '4' },
  { id: 'memory', label: 'Memory', icon: Brain, key: '5' },
  { id: 'settings', label: 'Settings', icon: SlidersHorizontal, key: '6' },
];

export function App() {
  const [settings, save, loaded] = useSettings();
  const [route, go] = useRoute();
  const { status, refresh } = useAIStatus(settings);
  const reduce = useReducedMotion();

  useEffect(() => {
    kvGet<number>('installedAt', 0).then((t) => { if (!t) kvSet('installedAt', Date.now()); });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
      const hit = NAV.find((n) => n.key === e.key);
      if (hit) go(hit.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go]);

  if (!loaded) return null;
  const showWelcome = route === 'welcome' || !settings.onboarded;

  return (
    <ToastProvider>
      <div className="relative min-h-screen">
        {showWelcome ? (
          <Welcome settings={settings} save={save} status={status} refreshStatus={refresh} onDone={() => go('today')} />
        ) : (
          <div className="relative z-10 mx-auto grid min-h-screen max-w-[1320px] grid-cols-1 lg:grid-cols-[248px_1fr]">
            <Rail route={route} go={go} status={status} paused={settings.paused} setPaused={(p) => save({ paused: p })} themeSetting={settings.theme} />
            <main className="min-w-0 px-5 pt-6 pb-24 sm:px-10 lg:px-14 lg:pt-10">
              {(route === 'today' || route === 'conversations') && <PlatformTabs threshold={settings.hotThreshold} />}
              <AnimatePresence mode="wait">
                <motion.div
                  key={route}
                  initial={reduce ? false : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduce ? undefined : { opacity: 0, y: -6 }}
                  transition={{ duration: 0.28, ease: [0.2, 0.7, 0.2, 1] }}
                >
                  {route === 'today' && <Today settings={settings} status={status} go={go} />}
                  {route === 'conversations' && <Conversations settings={settings} status={status} />}
                  {route === 'trends' && <Trends settings={settings} />}
                  {route === 'brand' && <Brand settings={settings} />}
                  {route === 'memory' && <Memory settings={settings} save={save} />}
                  {route === 'settings' && <SettingsView settings={settings} save={save} status={status} refreshStatus={refresh} />}
                </motion.div>
              </AnimatePresence>
            </main>
          </div>
        )}
      </div>
    </ToastProvider>
  );
}

function Rail({ route, go, status, paused, setPaused, themeSetting }: {
  route: Route; go: (r: Route) => void; status: AIStatus | null; paused: boolean; setPaused: (p: boolean) => void; themeSetting?: 'auto' | 'light' | 'dark';
}) {
  const dot = !status ? 'text-ink-3' : status.ok ? (status.preferredInstalled === false ? 'text-amber' : 'text-moss') : 'text-err';
  return (
    <aside className="sticky top-0 z-20 flex flex-col border-b border-rule bg-paper/90 px-5 py-4 backdrop-blur lg:h-screen lg:border-r lg:border-b-0 lg:bg-transparent lg:px-6 lg:py-10 lg:backdrop-blur-none">
      <div className="flex items-baseline justify-between lg:block">
        <div className="flex items-center justify-between gap-2">
          <a href="#today" className="block">
            <Logo size={24} />
          </a>
          <ThemeToggle settingsTheme={themeSetting} />
        </div>
        <p className="mt-3 hidden text-[12.5px] text-ink-3 lg:block">Your visibility desk</p>
      </div>

      <nav className="mt-3 -mx-2 flex gap-1 overflow-x-auto lg:mt-10 lg:grid lg:gap-0.5 lg:overflow-visible" aria-label="Sections">
        {NAV.map((n) => {
          const active = route === n.id;
          return (
            <button
              key={n.id}
              onClick={() => go(n.id)}
              aria-current={active ? 'page' : undefined}
              className={cx(
                'group relative flex h-9 shrink-0 items-center gap-3 rounded-[10px] px-2.5 text-[13.5px] transition-colors',
                active ? 'text-ink' : 'text-ink-2 hover:text-ink',
              )}
            >
              {active && (
                <motion.span layoutId="nav-active" className="absolute inset-0 rounded-[10px] bg-surface shadow-[0_1px_0_var(--color-rule),0_0_0_1px_var(--color-rule)]" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />
              )}
              <n.icon size={16} strokeWidth={1.75} className={cx('relative', active && 'text-ember')} />
              <span className="relative font-medium">{n.label}</span>
              <span className="relative ml-auto hidden font-mono text-[10.5px] text-ink-3 opacity-0 transition-opacity group-hover:opacity-100 lg:inline">{n.key}</span>
            </button>
          );
        })}
      </nav>

      <div className="mt-auto hidden gap-3 lg:grid">
        <div className="rounded-xl border border-rule bg-surface p-3.5">
          <div className="flex items-center gap-2 text-[12.5px] font-medium">
            <Circle size={8} className={cx('fill-current', dot)} />
            {status ? (status.ok ? 'Local AI ready' : 'AI unavailable') : 'Checking AI…'}
          </div>
          <div className="mt-1 truncate font-mono text-[11px] text-ink-3" title={status?.chatModel || ''}>
            {status?.ok ? status.chatModel : status?.error || '—'}
          </div>
        </div>
        <div className="flex items-center justify-between rounded-xl border border-rule bg-surface p-3.5">
          <div>
            <div className="text-[12.5px] font-medium">{paused ? 'Memory paused' : 'Learning'}</div>
            <div className="text-[11.5px] text-ink-3">{paused ? 'Nothing is recorded' : 'From your scrolling'}</div>
          </div>
          <Toggle checked={!paused} onChange={(on) => setPaused(!on)} label="Memory recording" />
        </div>
      </div>
    </aside>
  );
}
