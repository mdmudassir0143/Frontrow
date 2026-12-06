import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { motion } from 'motion/react';
import { db } from '@/lib/db';
import type { MyComment } from '@/lib/results';
import type { MemoryEvent, Platform, Settings } from '@/lib/types';
import { truncate } from '@/lib/text';
import { cx } from './ui';

const DAY = 86_400_000;
const DAYS = 14;

/** Older events may lack `platform`; the post id prefix tells us. */
function evPlatform(e: MemoryEvent): Platform | undefined {
  if (e.platform) return e.platform;
  if (e.postId?.startsWith('x:')) return 'x';
  if (e.postId?.startsWith('li:')) return 'linkedin';
  return undefined;
}

function dayStart(t: number) {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function useMetrics(platform: Platform, settings: Settings) {
  return useLiveQuery(async () => {
    const today = dayStart(Date.now());
    const from = today - (DAYS - 1) * DAY;
    const [posts, events, myRow] = await Promise.all([
      db.posts.where('lastSeen').above(from).toArray(),
      db.events.where('t').above(from).toArray(),
      db.kv.get('myComments'),
    ]);
    // Comments you posted: the same list "Did it work?" and the goal ring use.
    const C = ((myRow?.value as MyComment[] | undefined) ?? []).filter((c) => c.platform === platform && c.t >= from);
    const mineAll = (await db.posts.where('platform').equals(platform).toArray()).filter((p) => p.mine);
    const P = posts.filter((p) => p.platform === platform);
    const E = events.filter((e) => evPlatform(e) === platform);
    const week = Date.now() - 7 * DAY;

    const read = new Array(DAYS).fill(0);
    const joined = new Array(DAYS).fill(0);
    for (const p of P) if (!p.mine && p.firstSeen >= from) read[Math.floor((dayStart(p.firstSeen) - from) / DAY)]++;
    for (const c of C) joined[Math.floor((dayStart(c.t) - from) / DAY)]++;

    const avg = (k: 'likes' | 'comments') => (mineAll.length ? Math.round(mineAll.reduce((s, p) => s + (p.metrics?.[k] || 0), 0) / mineAll.length) : 0);
    const best = [...mineAll].sort((a, b) => (b.metrics?.likes || 0) - (a.metrics?.likes || 0))[0];

    return {
      readToday: P.filter((p) => !p.mine && p.firstSeen >= today).length,
      worth: P.filter((p) => !p.mine && !p.dismissed && !p.commented && p.lastSeen > Date.now() - 2 * DAY && p.score >= settings.hotThreshold).length,
      minutesToday: Math.round(E.filter((e) => e.type === 'dwell' && e.t >= today).reduce((s, e) => s + (e.seconds || 0), 0) / 60),
      copied: E.filter((e) => e.type === 'copy' && e.t >= week).length,
      joinedWeek: C.filter((c) => c.t >= week).length,
      reacted: E.filter((e) => (e.type === 'like' || e.type === 'repost' || e.type === 'save') && e.t >= week).length,
      read, joined, from,
      mine: { count: mineAll.length, likes: avg('likes'), comments: avg('comments'), best },
    };
  }, [platform, settings.hotThreshold]);
}

export function Metrics({ platform, settings }: { platform: Platform; settings: Settings }) {
  const m = useMetrics(platform, settings);
  const name = platform === 'x' ? 'X' : 'LinkedIn';
  const tiles: [string, number | undefined, string][] = [
    ['Read today', m?.readToday, 'posts'],
    ['Worth a comment', m?.worth, 'right now'],
    ['Drafts copied', m?.copied, 'last 7 days'],
    ['Comments posted', m?.joinedWeek, 'last 7 days'],
    ['Likes & reposts', m?.reacted, 'last 7 days'],
    ['Reading time', m?.minutesToday, 'min today'],
  ];

  return (
    <div className="grid gap-4">
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-rule bg-rule sm:grid-cols-3 xl:grid-cols-6">
        {tiles.map(([label, n, unit], i) => (
          <motion.div key={label} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.1 + i * 0.04 }} className="bg-paper px-5 py-4">
            <dt className="kicker">{label}</dt>
            <dd className="mt-2.5 flex items-baseline gap-1.5">
              <span className={cx('font-display text-[26px] leading-none tabular', label === 'Worth a comment' && !!n && 'text-ember')}>{n ?? '—'}</span>
              <span className="text-[11.5px] text-ink-3">{unit}</span>
            </dd>
          </motion.div>
        ))}
      </dl>

      <div className="grid gap-4 lg:grid-cols-[1fr_1fr_1.1fr]">
        <Bars title={`Posts read on ${name}`} unit={['post', 'posts']} values={m?.read} from={m?.from} tone="ink" />
        <Bars title="Conversations you joined" unit={['comment', 'comments']} values={m?.joined} from={m?.from} tone="ember" />
        <div className="rounded-2xl border border-rule bg-surface p-5">
          <div className="text-[13px] font-medium">Your posts on {name}</div>
          {m && m.mine.count === 0 ? (
            <p className="mt-3 text-[13px] leading-relaxed text-ink-3">
              None tracked yet. Open your {name} profile and Frontrow will read your posts, then show their reach here.
            </p>
          ) : (
            <>
              <div className="mt-4 grid grid-cols-3 gap-3">
                {([['Tracked', m?.mine.count], ['Avg likes', m?.mine.likes], ['Avg comments', m?.mine.comments]] as const).map(([l, v]) => (
                  <div key={l}>
                    <div className="font-display text-[22px] leading-none tabular">{v ?? '—'}</div>
                    <div className="mt-1.5 text-[11.5px] text-ink-3">{l}</div>
                  </div>
                ))}
              </div>
              {m?.mine.best && (
                <div className="mt-4 border-t border-rule pt-3">
                  <div className="kicker">Best so far · {m.mine.best.metrics?.likes || 0} likes</div>
                  <p className="mt-1.5 line-clamp-2 text-[12.5px] leading-snug text-ink-2">{truncate(m.mine.best.text, 160)}</p>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** A single-series 14-day bar chart with a hover readout. */
function Bars({ title, unit, values, from, tone }: { title: string; unit: [string, string]; values?: number[]; from?: number; tone: 'ink' | 'ember' }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...(values ?? [0]));
  const total = values?.reduce((a, b) => a + b, 0) ?? 0;
  const label = (i: number) => new Date((from ?? 0) + i * DAY).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const shown = hover ?? (values ? values.length - 1 : 0);

  return (
    <figure className="rounded-2xl border border-rule bg-surface p-5">
      <figcaption className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] font-medium">{title}</span>
        <span className="font-mono text-[11px] text-ink-3 tabular">{total} in 14 days</span>
      </figcaption>
      <div className="mt-1 h-5 text-[12px] text-ink-2 tabular" aria-live="polite">
        {values && <><span className="font-medium text-ink">{values[shown]}</span> {unit[values[shown] === 1 ? 0 : 1]} · {hover === null ? 'today' : label(shown)}</>}
      </div>
      <div className="mt-2 flex h-24 items-end gap-[2px] border-b border-rule" onMouseLeave={() => setHover(null)}>
        {(values ?? new Array(DAYS).fill(0)).map((v, i) => (
          <div
            key={i}
            className="flex h-full flex-1 cursor-default items-end"
            onMouseEnter={() => setHover(i)}
            aria-label={`${label(i)}: ${v} ${unit[v === 1 ? 0 : 1]}`}
            role="img"
          >
            <motion.div
              initial={{ height: 0 }}
              animate={{ height: v ? `${Math.max(4, (v / max) * 100)}%` : 2 }}
              transition={{ duration: 0.5, delay: i * 0.015, ease: [0.2, 0.7, 0.2, 1] }}
              className={cx(
                'w-full rounded-t-[4px] transition-opacity',
                !v ? 'bg-rule' : tone === 'ember' ? 'bg-ember' : 'bg-ink-2',
                hover !== null && hover !== i && 'opacity-40',
              )}
            />
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between font-mono text-[10.5px] text-ink-3">
        <span>{values ? label(0) : ''}</span><span>Today</span>
      </div>
    </figure>
  );
}
