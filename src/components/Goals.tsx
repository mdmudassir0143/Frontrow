import { useLiveQuery } from 'dexie-react-hooks';
import { Flame } from 'lucide-react';
import { db } from '@/lib/db';
import { goalsFor, goalState, type GoalState } from '@/lib/goals';
import type { Platform, Settings } from '@/lib/types';
import { cx } from './dashboard/ui';

export function useGoals(settings: Settings, platform: Platform): GoalState | undefined {
  const goals = goalsFor(settings, platform);
  return useLiveQuery(async () => {
    const since = Date.now() - 90 * 86_400_000;
    const [events, samples] = await Promise.all([
      db.events.where('t').above(since).filter((e) => e.type === 'comment').toArray(),
      db.voice.where('t').above(Date.now() - 8 * 86_400_000).toArray(),
    ]);
    return goalState(events, samples, goals, Date.now(), platform);
  }, [goals.commentGoal, goals.postGoal, platform]);
}

/** A progress ring: progress towards a goal. */
function Ring({ value, goal, size = 44, label }: { value: number; goal: number; size?: number; label: string }) {
  const r = (size - 6) / 2, c = 2 * Math.PI * r, p = Math.min(1, value / goal);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${value} of ${goal} ${label}`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-rule)" strokeWidth="5" />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-ember)" strokeWidth="5" strokeLinecap="round"
        strokeDasharray={`${c * p} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} style={{ transition: 'stroke-dasharray .5s ease' }} />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" fontSize={size * 0.3} fontWeight="600" fill="var(--color-ink)">{value}</text>
    </svg>
  );
}

function Line({ done, left, period }: { done: boolean; left: number; period: string }) {
  return <>{done ? 'Goal done' : `${left} left ${period}`}</>;
}

/** Compact strip for the popup: one ring for today's comments, one for this week's posts. */
export function GoalStrip({ settings, platform }: { settings: Settings; platform: Platform }) {
  const g = useGoals(settings, platform);
  if (!g) return null;
  return (
    <div className="flex items-center gap-3 rounded-[12px] border border-rule bg-surface px-3 py-2">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <Ring value={g.commentsToday} goal={g.commentGoal} size={34} label="comments today" />
        <div className="min-w-0 text-[11.5px] leading-tight">
          <div className="font-medium">Comments</div>
          <div className="text-ink-3"><Line done={g.commentsToday >= g.commentGoal} left={g.commentGoal - g.commentsToday} period="today" /></div>
        </div>
      </div>
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <Ring value={g.postsThisWeek} goal={g.postGoal} size={34} label="posts this week" />
        <div className="min-w-0 text-[11.5px] leading-tight">
          <div className="font-medium">Posts</div>
          <div className="text-ink-3"><Line done={g.postsThisWeek >= g.postGoal} left={g.postGoal - g.postsThisWeek} period="this week" /></div>
        </div>
      </div>
      {g.streak > 0 && <span className="inline-flex items-center gap-1 text-[12px] font-medium text-ember" title={`Comment goal hit ${g.streak} days in a row`}><Flame size={13} /> {g.streak}</span>}
    </div>
  );
}

/** Card for the dashboard: today's comments, this week's posts, the last 7 days, streak. */
export function GoalCard({ settings, platform }: { settings: Settings; platform: Platform }) {
  const g = useGoals(settings, platform);
  if (!g) return null;
  const days = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  return (
    <div className="grid gap-5 rounded-2xl border border-rule bg-surface p-5 md:grid-cols-[auto_auto_1fr_auto] md:items-center md:gap-8">
      <div className="flex items-center gap-3">
        <Ring value={g.commentsToday} goal={g.commentGoal} size={56} label="comments today" />
        <div>
          <div className="text-[14px] font-medium">{g.commentsToday} of {g.commentGoal} comments</div>
          <div className="mt-0.5 text-[12.5px] text-ink-3">today</div>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <Ring value={g.postsThisWeek} goal={g.postGoal} size={56} label="posts this week" />
        <div>
          <div className="text-[14px] font-medium">{g.postsThisWeek} of {g.postGoal} posts</div>
          <div className="mt-0.5 text-[12.5px] text-ink-3">this week</div>
        </div>
      </div>
      <div className="flex items-end gap-1.5 md:justify-center" aria-label="Comments, last 7 days">
        {g.week.map((d, i) => (
          <div key={d.day} className="grid justify-items-center gap-1" title={`${new Date(d.day).toLocaleDateString(undefined, { weekday: 'short' })}: ${d.count} comments`}>
            <div className={cx('size-6 rounded-md', d.hit ? 'bg-ember' : d.count ? 'bg-ember/30' : 'bg-sunk', i === 6 && 'ring-2 ring-ink/20')} />
            <span className="font-mono text-[10px] text-ink-3">{days[(new Date(d.day).getDay() + 6) % 7]}</span>
          </div>
        ))}
      </div>
      <div className="md:text-right">
        <div className={cx('inline-flex items-center gap-1.5 font-display text-[22px] leading-none', g.streak ? 'text-ember' : 'text-ink-3')}><Flame size={18} /> {g.streak}</div>
        <div className="mt-1 text-[12px] text-ink-3">day streak</div>
      </div>
    </div>
  );
}
