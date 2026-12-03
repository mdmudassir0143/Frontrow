import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowUpRight, RefreshCw, WifiOff } from 'lucide-react';
import { getTrends } from '@/lib/trends';
import { nicheList } from '@/lib/settings';
import type { Settings, TrendItem } from '@/lib/types';
import { Button, Callout, SectionHead, cx } from './ui';
import { useAction, useKV, timeAgo } from './hooks';

export function Trends({ settings }: { settings: Settings }) {
  const interest = useKV<Record<string, number>>('interest', {});
  const [data, setData] = useState<{ items: TrendItem[]; t: number; errors: string[]; offline?: boolean } | null>(null);
  const [filter, setFilter] = useState<'relevant' | 'all'>('relevant');
  const load = useAction(async (force: boolean) => {
    setData(await getTrends(settings, { force, interest, niche: nicheList(settings) }));
  });

  useEffect(() => { load.run(false); }, []);

  const items = useMemo(() => {
    const all = data?.items || [];
    return filter === 'relevant' ? all.filter((i) => (i.relevance || 0) > 0).slice(0, 40) : all.slice(0, 80);
  }, [data, filter]);

  return (
    <div className="grid gap-8">
      <SectionHead
        kicker="Free public sources"
        title="Trends"
        aside={
          <>
            <span className="hidden font-mono text-[11px] text-ink-3 sm:inline">{data?.t ? `Updated ${timeAgo(data.t)} ago` : ''}</span>
            <Button variant="quiet" busy={load.busy} onClick={() => load.run(true)}>{!load.busy && <RefreshCw size={14} />} Refresh</Button>
          </>
        }
      />

      {data?.offline && (
        <Callout tone="warn" title="You're offline — showing the last saved trends.">
          {data.items.length ? null : 'Nothing saved yet. Trends will appear the first time you are online.'}
        </Callout>
      )}
      {!!data?.errors?.length && !data.offline && (
        <p className="font-mono text-[11.5px] text-ink-3">Some sources failed: {data.errors.join(' · ')}</p>
      )}

      <div className="flex items-center gap-2">
        {(['relevant', 'all'] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={cx('h-8 rounded-full px-3.5 text-[12.5px] font-medium transition-colors', filter === f ? 'bg-ink text-paper' : 'text-ink-2 hover:bg-sunk')}
          >
            {f === 'relevant' ? 'Relevant to you' : 'Everything'}
          </button>
        ))}
        <span className="ml-2 text-[12.5px] text-ink-3">Add subreddits and RSS feeds in Settings.</span>
      </div>

      {load.busy && !data && <p className="kicker">Fetching Hacker News, Google Trends{settings.subreddits ? ', Reddit' : ''}…</p>}

      {data && items.length === 0 && !load.busy && (
        <div className="rounded-2xl border border-dashed border-rule p-8 text-[14px] text-ink-2">
          {data.items.length
            ? 'Nothing matches your niche yet. Add topics in Settings, or switch to “Everything”.'
            : <span className="inline-flex items-center gap-2"><WifiOff size={15} /> No trend data yet.</span>}
        </div>
      )}

      <ol className="grid">
        {items.map((it, i) => (
          <motion.li
            key={`${it.url}${i}`}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: Math.min(i, 12) * 0.025 }}
            className="border-b border-rule last:border-b-0"
          >
            <a href={it.url} target="_blank" rel="noreferrer" className="group grid grid-cols-[40px_1fr_auto] items-baseline gap-4 py-4">
              <span className="font-mono text-[12px] text-ink-3 tabular">{String(i + 1).padStart(2, '0')}</span>
              <span className="min-w-0">
                <span className="block text-[15.5px] leading-snug text-ink group-hover:text-ember">{it.title}</span>
                <span className="mt-1 block font-mono text-[11px] text-ink-3">{it.source}{it.meta ? ` · ${it.meta}` : ''}</span>
              </span>
              <span className="flex items-center gap-3">
                {(it.relevance ?? 0) > 0 && (
                  <span className="hidden h-[3px] w-16 overflow-hidden rounded-full bg-rule sm:block" title={`Relevance ${it.relevance}`}>
                    <span className="block h-full bg-ember" style={{ width: `${it.relevance}%` }} />
                  </span>
                )}
                <ArrowUpRight size={15} className="text-ink-3 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-ink" />
              </span>
            </a>
          </motion.li>
        ))}
      </ol>
    </div>
  );
}
