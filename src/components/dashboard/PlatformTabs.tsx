import { useLiveQuery } from 'dexie-react-hooks';
import { motion } from 'motion/react';
import { db } from '@/lib/db';
import type { Platform } from '@/lib/types';
import { PlatformMark, cx } from './ui';
import { usePlatform } from './hooks';

const TABS: { id: Platform; label: string }[] = [
  { id: 'linkedin', label: 'LinkedIn' },
  { id: 'x', label: 'X' },
];

/** LinkedIn | X switch. Everything below it on Today and Conversations follows it. */
export function PlatformTabs({ threshold }: { threshold: number }) {
  const [platform, setPlatform] = usePlatform();
  const hot = useLiveQuery(async () => {
    const rows = await db.posts.where('lastSeen').above(Date.now() - 2 * 86_400_000).toArray();
    const n: Record<Platform, number> = { linkedin: 0, x: 0 };
    for (const p of rows) if (!p.mine && !p.dismissed && !p.commented && p.score >= threshold) n[p.platform]++;
    return n;
  }, [threshold]);

  return (
    <div role="tablist" aria-label="Network" className="mb-10 flex gap-1 border-b border-rule">
      {TABS.map((t) => {
        const active = platform === t.id;
        return (
          <button
            key={t.id}
            role="tab"
            aria-selected={active}
            onClick={() => setPlatform(t.id)}
            className={cx('relative -mb-px flex h-11 items-center gap-2.5 px-3 text-[14px] font-medium transition-colors', active ? 'text-ink' : 'text-ink-3 hover:text-ink-2')}
          >
            <span className={cx('transition-opacity', !active && 'opacity-60 grayscale')}><PlatformMark platform={t.id} size={18} /></span>
            {t.label}
            {!!hot?.[t.id] && (
              <span className={cx('rounded-full px-1.5 py-0.5 font-mono text-[10.5px] leading-none tabular', active ? 'bg-ember text-white' : 'bg-sunk text-ink-3')}>{hot[t.id]}</span>
            )}
            {active && <motion.span layoutId="platform-tab" className="absolute inset-x-1 -bottom-px h-[2px] rounded-full bg-ink" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
          </button>
        );
      })}
    </div>
  );
}
