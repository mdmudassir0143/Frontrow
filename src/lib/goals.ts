// Daily comment goal, weekly post goal and the streak (days in a row the comment goal was met).
import type { Platform, VoiceSample } from './types';

const DAY = 86_400_000;
export const dayStart = (t: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
/** Monday 00:00 of the week containing t. */
export const weekStart = (t: number) => { const d = new Date(dayStart(t)); return d.getTime() - ((d.getDay() + 6) % 7) * DAY; };

export interface GoalState {
  commentsToday: number; commentGoal: number;
  postsThisWeek: number; postGoal: number;
  /** Days in a row (ending today, or yesterday if today isn't done yet) with the comment goal met. */
  streak: number;
  /** Last 7 days, oldest first: comments posted and whether the goal was met. */
  week: { day: number; count: number; hit: boolean }[];
}

export function goalState(
  /** Your posted comments: the same list "Did it work?" shows. */
  comments: { t: number; platform?: Platform; text?: string }[],
  samples: Pick<VoiceSample, 't' | 'kind' | 'platform' | 'posted'>[],
  goals: { commentGoal: number; postGoal: number },
  now = Date.now(),
  platform?: Platform,
): GoalState {
  const mine = (p?: Platform) => !platform || p === platform;
  const perDay = new Map<number, number>();
  const seen = new Set<string>();
  for (const e of comments) {
    if (!mine(e.platform)) continue;
    const key = e.text ? `${dayStart(e.t)}|${e.text.trim()}` : ''; // same text twice in a day = one comment
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    perDay.set(dayStart(e.t), (perDay.get(dayStart(e.t)) ?? 0) + 1);
  }
  const today = dayStart(now);
  const goal = Math.max(1, goals.commentGoal);
  const hit = (d: number) => (perDay.get(d) ?? 0) >= goal;
  let streak = 0;
  // Today still counts as "in progress": the streak carries on from yesterday until today is over.
  for (let d = hit(today) ? today : today - DAY; hit(d); d -= DAY) streak++;
  return {
    commentsToday: perDay.get(today) ?? 0,
    commentGoal: goal,
    postsThisWeek: samples.filter((v) => v.kind === 'post' && v.posted && v.t >= weekStart(now) && mine(v.platform)).length,
    postGoal: Math.max(1, goals.postGoal),
    streak,
    week: Array.from({ length: 7 }, (_, i) => { const d = today - (6 - i) * DAY; return { day: d, count: perDay.get(d) ?? 0, hit: hit(d) }; }),
  };
}

export const goalsFor = (s: { dailyCommentGoal: number; weeklyPostGoal: number; xDailyCommentGoal: number; xWeeklyPostGoal: number }, p: Platform) =>
  p === 'x' ? { commentGoal: s.xDailyCommentGoal, postGoal: s.xWeeklyPostGoal } : { commentGoal: s.dailyCommentGoal, postGoal: s.weeklyPostGoal };
