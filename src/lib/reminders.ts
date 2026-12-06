// "Good time to post": a nudge when one of your best posting windows starts.
import { blockLabel, DAYS, type Cell } from './besttime';

/**
 * The best-time cell that is starting right now (within its first hour), unless you were already
 * reminded today on this network or have already posted there today.
 */
export function reminderDue(best: Cell[], now: Date, opts: { lastSentDay?: string; postedToday: boolean }): Cell | null {
  const today = now.toDateString();
  if (opts.postedToday || opts.lastSentDay === today) return null;
  const day = (now.getDay() + 6) % 7; // Monday = 0, like besttime.ts
  const block = Math.floor(now.getHours() / 3);
  const intoBlock = (now.getHours() % 3) * 60 + now.getMinutes();
  return best.find((c) => c.day === day && c.block === block && intoBlock < 60) ?? null;
}

export function reminderText(platform: 'linkedin' | 'x', cell: Cell, ideaHook?: string) {
  const name = platform === 'x' ? 'X' : 'LinkedIn';
  return {
    title: `Good time to post on ${name}`,
    message: `${DAYS[cell.day]} ${blockLabel(cell.block)} is one of your best windows${cell.lift ? ` (${cell.lift.toFixed(1)}× usual engagement)` : ''}.${ideaHook ? ` Idea: “${ideaHook.slice(0, 90)}”` : ''}`,
  };
}
