// When do posts like yours get the most engagement? Learned from posts seen in your feed
// (and your own posts, weighted higher), grouped by weekday and 3-hour block of local time.
import type { Platform, StoredPost } from './types';

export const BLOCKS = 8; // 3-hour blocks: 12am, 3am, ... 9pm
export const MIN_SAMPLES = 20;

export interface Cell { day: number; block: number; n: number; lift: number | null }
export interface BestTime {
  cells: Cell[];
  samples: number;
  own: number;
  best: Cell[];
}

/** Monday = 0 ... Sunday = 6 */
const dayOf = (d: Date) => (d.getDay() + 6) % 7;

function median(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * A post counts if we know its posting hour (seen within 24h of posting, so "3h" is precise enough)
 * and it had at least an hour to collect engagement.
 */
export function usable(p: StoredPost): boolean {
  if (!p.postedAt) return false;
  if (p.firstSeen - p.postedAt > 24 * 3_600_000 && !p.mine) return false;
  return p.lastSeen - p.postedAt >= 3_600_000;
}

/** Engagement per hour since posting, comments weighted above likes. */
export function rate(p: StoredPost): number {
  const hours = Math.max(1, (p.lastSeen - p.postedAt!) / 3_600_000);
  return (p.metrics.likes + 3 * p.metrics.comments + 2 * p.metrics.reposts) / Math.min(hours, 48);
}

export function bestTime(posts: StoredPost[], platform: Platform): BestTime {
  const rows = posts.filter((p) => p.platform === platform && usable(p));
  const buckets = new Map<string, number[]>();
  const all: number[] = [];
  let own = 0;
  for (const p of rows) {
    const d = new Date(p.postedAt!);
    const key = `${dayOf(d)}:${Math.floor(d.getHours() / 3)}`;
    const v = Math.log1p(rate(p));
    const copies = p.mine ? 3 : 1; // your own results count more than strangers'
    if (p.mine) own++;
    for (let i = 0; i < copies; i++) {
      (buckets.get(key) ?? buckets.set(key, []).get(key)!).push(v);
      all.push(v);
    }
  }
  const base = all.length ? median(all) : 0;
  const cells: Cell[] = [];
  for (let day = 0; day < 7; day++) {
    for (let block = 0; block < BLOCKS; block++) {
      const vs = buckets.get(`${day}:${block}`) ?? [];
      cells.push({ day, block, n: vs.length, lift: vs.length >= 2 && base > 0 ? Math.expm1(median(vs)) / Math.expm1(base) : null });
    }
  }
  const best = cells.filter((c) => c.lift != null && c.n >= 3).sort((a, b) => b.lift! - a.lift!).slice(0, 3);
  return { cells, samples: rows.length, own, best };
}

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export function blockLabel(b: number) {
  const h = (x: number) => (x % 12 === 0 ? 12 : x % 12) + (x < 12 || x === 24 ? 'am' : 'pm');
  return `${h(b * 3)}–${h(b * 3 + 3)}`;
}
