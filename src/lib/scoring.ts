// Comment-opportunity scoring. Pure functions, easy to test and tune.
import type { Metrics, Settings } from './types';
import { matchesTarget } from './brand';

const HOUR = 3_600_000;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

export interface Scorable {
  topics: string[];
  metrics: Metrics;
  metricsHistory?: (Metrics & { t: number })[];
  postedAt: number | null;
  firstSeen?: number;
  author?: string;
  authorHeadline?: string;
}

export interface ScoreContext {
  interest: Record<string, number>;
  affinity: Record<string, number>;
  niche: string[];
  weights?: Settings['weights'];
  /** People you want relationships with (brand.connections), matched on the author's name and headline. */
  targets?: string[];
}

export function topicScore(topics: string[], interest: Record<string, number>, niche: string[]): number {
  if (!topics.length) return 0;
  let s = 0;
  for (const t of topics) {
    s += Math.max(0, interest[t] || 0);
    for (const n of niche) if (t === n || t.includes(n) || (n.includes(t) && t.length > 3)) s += 6;
  }
  return clamp01(Math.tanh(s / 12));
}

export function recencyScore(ageHours: number | null): number {
  if (ageHours == null || Number.isNaN(ageHours)) return 0.5;
  return Math.exp(-Math.max(0, ageHours) / 12);
}

export function ageHoursOf(p: Scorable, now = Date.now()): number | null {
  const t = p.postedAt || p.firstSeen;
  return t ? (now - t) / HOUR : null;
}

const engagement = (m: Partial<Metrics>) => (m.likes || 0) + 3 * (m.comments || 0) + 2 * (m.reposts || 0);

export function velocityScore(p: Scorable, now = Date.now()): number {
  const h = p.metricsHistory || [];
  let perHour: number;
  if (h.length >= 2) {
    const a = h[0], b = h[h.length - 1];
    const dt = Math.max(0.25, (b.t - a.t) / HOUR);
    perHour = Math.max(0, engagement(b) - engagement(a)) / dt;
  } else {
    perHour = engagement(p.metrics) / Math.max(0.5, ageHoursOf(p, now) ?? 6);
  }
  return clamp01(Math.log10(1 + perHour) / 2.5);
}

export const crowdScore = (comments = 0) => 1 / (1 + comments / 25);

export function authorScore(affinity: Record<string, number>, author?: string): number {
  return author ? clamp01(Math.tanh((affinity[author] || 0) / 10)) : 0;
}

export function scorePost(p: Scorable, ctx: ScoreContext, now = Date.now()) {
  const w = ctx.weights || { topic: 0.35, recency: 0.2, velocity: 0.2, crowd: 0.1, author: 0.15, people: 0.2 };
  const target = matchesTarget(`${p.author || ''} ${p.authorHeadline || ''}`, ctx.targets || []);
  const age = ageHoursOf(p, now);
  const parts = {
    topic: topicScore(p.topics, ctx.interest, ctx.niche),
    recency: recencyScore(age),
    velocity: velocityScore(p, now),
    crowd: crowdScore(p.metrics.comments),
    author: authorScore(ctx.affinity, p.author),
    people: target ? 1 : 0,
  };
  const keys = (Object.keys(w) as (keyof typeof w)[]).filter((k) => k in parts);
  // "People" only counts once you've said who you want to connect with; until then it doesn't dilute the rest.
  const used = ctx.targets?.length ? keys : keys.filter((k) => k !== 'people');
  const wsum = used.reduce((s, k) => s + (w[k] ?? 0), 0) || 1;
  const score = Math.round((used.reduce((s, k) => s + (w[k] ?? 0) * parts[k], 0) / wsum) * 100);

  const reasons: string[] = [];
  if (parts.topic > 0.5) reasons.push('In your niche');
  else if (parts.topic > 0.2) reasons.push('Near your topics');
  if (age != null && age < 3) reasons.push('Fresh');
  if (parts.velocity > 0.5) reasons.push('Rising fast');
  if (p.metrics.comments < 10) reasons.push('Few comments yet');
  if (target) reasons.push(`Someone you want to connect with (${target})`);
  else if (parts.author > 0.3) reasons.push('Someone you engage with');
  return { score, parts, reasons };
}
