import { useLiveQuery } from 'dexie-react-hooks';
import { Flame } from 'lucide-react';
import { db } from '@/lib/db';
import { goalState, type GoalState } from '@/lib/goals';
import type { Platform, Settings } from '@/lib/types';
import { cx } from './dashboard/ui';

export function useGoals(settings: Settings, platform?: Platform): GoalState | undefined {
  return useLiveQuery(async () => {
    const since = Date.now() - 90 * 86_400_000;
    const [events, samples] = await Promise.all([
      db.events.where('t').above(since).filter((e) => e.type === 'comment').toArray(),
      db.voice.where('t').above(Date.now() - 8 * 86_400_000).toArray(),
    ]);
    return goalState(events, samples, { commentGoal: settings.dailyCommentGoal, postGoal: settings.weeklyPostGoal }, Date.now(), platform);
  }, [settings.dailyCommentGoal, settings.weeklyPostGoal, platform]);
}

/** A progress ring: how many of today's comments you've posted. */
function Ring({ value, goal, size = 44 }: { value: number; goal: number; size?: number }) {
  const r = (size - 6) / 2, c = 2 * Math.PI * r, p = Math.min(1, value / goal);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${value} of ${goal} comments today`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-rule)" strokeWidth="5" />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-ember)" strokeWidth="5" strokeLinecap="round"
        strokeDasharray={`${c * p} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} style={{ transition: 'stroke-dasharray .5s ease' }} />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" fontSize={size * 0.3} fontWeight="600" fill="var(--color-ink)">{value}</text>
    </svg>
  );
}

/** Compact strip for the popup. */
export function GoalStrip({ settings }: { settings: Settings }) {
  const g = useGoals(settings);
  if (!g) return null;
  const done = g.commentsToday >= g.commentGoal;
  return (
    <div className="flex items-center gap-3 rounded-[12px] border border-rule bg-surface px-3 py-2">
      <Ring value={g.commentsToday} goal={g.commentGoal} size={36} />
      <div className="min-w-0 flex-1 text-[12px] leading-tight">
        <div className="font-medium">{done ? 'Daily goal done' : `${g.commentGoal - g.commentsToday} more comment${g.commentGoal - g.commentsToday === 1 ? '' : 's'} today`}</div>
        <div className="text-ink-3">Posts this week: {g.postsThisWeek}/{g.postGoal}</div>
      </div>
      {g.streak > 0 && <span className="inline-flex items-center gap-1 text-[12px] font-medium text-ember" title={`${g.streak} days in a row`}><Flame size={13} /> {g.streak}</span>}
    </div>
  );
}

/** Card for the dashboard: today, the last 7 days, posts this week, streak. */
export function GoalCard({ settings, platform }: { settings: Settings; platform?: Platform }) {
  const g = useGoals(settings);
  if (!g) return null;
  const days = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  return (
    <div className="grid gap-4 rounded-2xl border border-rule bg-surface p-5 sm:grid-cols-[auto_1fr_auto] sm:items-center">
      <div className="flex items-center gap-4">
        <Ring value={g.commentsToday} goal={g.commentGoal} size={60} />
        <div>
          <div className="text-[14px] font-medium">{g.commentsToday >= g.commentGoal ? 'Daily goal done' : `${g.commentsToday} of ${g.commentGoal} comments today`}</div>
          <div className="mt-0.5 text-[12.5px] text-ink-3">Posts this week: {g.postsThisWeek} of {g.postGoal}{platform ? ' (all networks)' : ''}</div>
        </div>
      </div>
      <div className="flex items-end gap-1.5 sm:justify-center" aria-label="Last 7 days">
        {g.week.map((d, i) => (
          <div key={d.day} className="grid justify-items-center gap-1" title={`${new Date(d.day).toLocaleDateString(undefined, { weekday: 'short' })}: ${d.count} comments`}>
            <div className={cx('size-6 rounded-md', d.hit ? 'bg-ember' : d.count ? 'bg-ember/30' : 'bg-sunk', i === 6 && 'ring-2 ring-ink/20')} />
            <span className="font-mono text-[10px] text-ink-3">{days[(new Date(d.day).getDay() + 6) % 7]}</span>
          </div>
        ))}
      </div>
      <div className="text-right">
        <div className={cx('inline-flex items-center gap-1.5 font-display text-[22px] leading-none', g.streak ? 'text-ember' : 'text-ink-3')}><Flame size={18} /> {g.streak}</div>
        <div className="mt-1 text-[12px] text-ink-3">day streak</div>
      </div>
    </div>
  );
}
