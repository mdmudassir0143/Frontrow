import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AnimatePresence, motion } from 'motion/react';
import { db } from '@/lib/db';
import type { AIStatus } from '@/lib/ai';
import type { Settings } from '@/lib/types';
import { AIBanner } from './AIBanner';
import { PostRow } from './PostRow';
import { EmptyFeed } from './Today';
import { SectionHead, Toggle, cx } from './ui';
import { usePlatform } from './hooks';

const WINDOWS = [
  { id: 24, label: '24h' },
  { id: 48, label: '48h' },
  { id: 168, label: '7 days' },
];

function Segmented<T extends string | number>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { id: T; label: string }[] }) {
  return (
    <div className="inline-flex rounded-[10px] border border-rule bg-surface p-0.5" role="radiogroup">
      {options.map((o) => (
        <button
          key={String(o.id)}
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={cx('relative h-8 rounded-[8px] px-3 text-[12.5px] font-medium transition-colors', value === o.id ? 'text-paper' : 'text-ink-2 hover:text-ink')}
        >
          {value === o.id && <motion.span layoutId={`seg-${options.map((x) => x.id).join()}`} className="absolute inset-0 rounded-[8px] bg-ink" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
          <span className="relative">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export function Conversations({ settings, status }: { settings: Settings; status: AIStatus | null }) {
  const [platform] = usePlatform();
  const [hours, setHours] = useState(48);
  const [onlyHot, setOnlyHot] = useState(false);
  const [showDone, setShowDone] = useState(false);

  const posts = useLiveQuery(async () => {
    const rows = await db.posts.where('lastSeen').above(Date.now() - hours * 3_600_000).toArray();
    return rows
      .filter((p) => !p.mine && !p.dismissed)
      .filter((p) => showDone || !p.commented)
      .filter((p) => p.platform === platform)
      .filter((p) => !onlyHot || p.score >= settings.hotThreshold)
      .sort((a, b) => b.score - a.score)
      .slice(0, 60);
  }, [platform, hours, onlyHot, showDone, settings.hotThreshold]);

  return (
    <div className="grid gap-8">
      <SectionHead kicker="Ranked by opportunity" title="Conversations" />
      <AIBanner status={status} compact />
      <div className="flex flex-wrap items-center gap-3">
        <Segmented value={hours} onChange={setHours} options={WINDOWS} />
        <label className="ml-auto flex items-center gap-2.5 text-[13px] text-ink-2">
          Only “worth a comment” <Toggle checked={onlyHot} onChange={setOnlyHot} label="Only worth a comment" />
        </label>
        <label className="flex items-center gap-2.5 text-[13px] text-ink-2">
          Show ones I joined <Toggle checked={showDone} onChange={setShowDone} label="Show posts I commented on" />
        </label>
      </div>
      <p className="-mt-3 max-w-[70ch] text-[13px] text-ink-3">
        Score = how close it is to your topics, how fresh, how fast it's rising, how few comments it has (so yours gets seen), and whether you know the author.
      </p>
      {posts && posts.length === 0 ? (
        <EmptyFeed platform={platform} />
      ) : (
        <ul>
          <AnimatePresence initial={false}>
            {posts?.map((p, i) => <PostRow key={p.id} post={p} settings={settings} index={i} />)}
          </AnimatePresence>
        </ul>
      )}
    </div>
  );
}
