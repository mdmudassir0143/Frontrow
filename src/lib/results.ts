// "Did it work?": the comments you posted, what happened to them, and which reply styles work for you.
import { kvGet, kvSet } from './db';
import { textSimilarity } from './text';
import type { MemoryEvent, Platform, StoredPost } from './types';

export interface MyComment {
  id: string;
  platform: Platform;
  postId?: string;
  postUrl: string;
  postAuthor: string;
  postAuthorHandle: string;
  text: string;
  /** The draft style it came from (Supportive, Question, Polish...), or "Your own". */
  style: string;
  /** Changed the draft before posting. */
  edited: boolean;
  t: number;
  likes: number;
  replies: number;
  authorReplied: boolean;
  /** Last time Frontrow saw this comment on the page (undefined = not seen since posting). */
  checkedAt?: number;
}

/** A top-level comment on a post, as read from the page, with what's visible about its replies. */
export interface CommentThread {
  author: string;
  handle?: string;
  text: string;
  likes: number;
  /** Reply count shown by the site ("3 replies"), or visible replies counted. */
  replies: number;
  /** Names/handles of people whose replies are visible under it. */
  repliers: string[];
}

const KEY = 'myComments';
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9@]/g, '');

/** You posted a comment: remember it, with the draft style it came from. */
export async function rememberMyComment(ev: MemoryEvent, post: StoredPost | undefined, recentDrafts: MemoryEvent[]) {
  if (!ev.text) return;
  let style = 'Your own', sim = 0, source = '';
  for (const d of recentDrafts) {
    const s = textSimilarity(d.text || '', ev.text);
    if (s > sim) { sim = s; style = d.angle || 'Draft'; source = d.text || ''; }
  }
  if (sim < 0.5) style = 'Your own';
  const all = await kvGet<MyComment[]>(KEY, []);
  const id = `${ev.platform}:${ev.postId || ''}:${ev.t}`;
  all.push({
    id, platform: ev.platform ?? 'linkedin', postId: ev.postId, postUrl: post?.url || ev.url || '',
    postAuthor: post?.author || '', postAuthorHandle: post?.authorHandle || '',
    text: ev.text, style, edited: style !== 'Your own' && source.trim() !== ev.text.trim(), t: ev.t,
    likes: 0, replies: 0, authorReplied: false,
  });
  await kvSet(KEY, all.slice(-300));
}

/** The page showed comments on a post you commented on: find yours and record how it's doing. */
export async function recordOutcome(postId: string, threads: CommentThread[]) {
  const all = await kvGet<MyComment[]>(KEY, []);
  let changed = 0;
  for (const c of all) {
    if (c.postId !== postId) continue;
    const mine = threads
      .map((th) => ({ th, sim: th.text.slice(0, 60) && c.text.startsWith(th.text.slice(0, 40)) ? 1 : textSimilarity(th.text, c.text) }))
      .sort((a, b) => b.sim - a.sim)[0];
    if (!mine || mine.sim < 0.55) continue;
    const author = [norm(c.postAuthor), norm(c.postAuthorHandle)].filter(Boolean);
    const byAuthor = mine.th.repliers.some((r) => author.includes(norm(r)) || author.includes(norm(r.replace(/^@/, ''))));
    c.likes = Math.max(c.likes, mine.th.likes);
    c.replies = Math.max(c.replies, mine.th.replies, mine.th.repliers.length);
    c.authorReplied = c.authorReplied || byAuthor;
    c.checkedAt = Date.now();
    changed++;
  }
  if (changed) await kvSet(KEY, all);
  return changed;
}

/** Seen again at least 6 hours after posting: long enough for its result to mean something. */
export const hasResult = (c: MyComment) => !!c.checkedAt && c.checkedAt - c.t >= 6 * 3_600_000;

export interface StyleStat { style: string; n: number; checked: number; avgLikes: number; replyRate: number; authorRate: number }

/** Per reply style, over comments that have a result (seen again 6+ hours after posting). */
export function styleStats(comments: MyComment[]): StyleStat[] {
  const by = new Map<string, MyComment[]>();
  for (const c of comments) (by.get(c.style) ?? by.set(c.style, []).get(c.style)!).push(c);
  return [...by.entries()].map(([style, cs]) => {
    const seen = cs.filter(hasResult);
    const k = Math.max(1, seen.length);
    return {
      style, n: cs.length, checked: seen.length,
      avgLikes: seen.reduce((a, c) => a + c.likes, 0) / k,
      replyRate: seen.filter((c) => c.replies > 0).length / k,
      authorRate: seen.filter((c) => c.authorReplied).length / k,
    };
  }).sort((a, b) => b.checked - a.checked || b.n - a.n);
}

/** A line for the comment prompt once there's enough evidence (5+ checked comments). */
export function whatWorksLine(comments: MyComment[]): string {
  const stats = styleStats(comments).filter((s) => s.checked >= 2);
  if (stats.reduce((a, s) => a + s.checked, 0) < 5 || stats.length < 2) return '';
  const best = [...stats].sort((a, b) => b.authorRate - a.authorRate || b.avgLikes - a.avgLikes)[0];
  const worst = [...stats].sort((a, b) => a.authorRate - b.authorRate || a.avgLikes - b.avgLikes)[0];
  if (best.style === worst.style) return '';
  return `- What has worked for them: "${best.style}" replies get the author to reply ${Math.round(best.authorRate * 100)}% of the time and ${best.avgLikes.toFixed(1)} likes on average, versus ${Math.round(worst.authorRate * 100)}% for "${worst.style}". Lean towards what works.`;
}

/** Comments posted 1-7 days ago that haven't been seen since: worth opening again. */
export function toRevisit(comments: MyComment[], now = Date.now()) {
  return comments.filter((c) => !hasResult(c))
    .filter((c) => now - c.t > 86_400_000 && now - c.t < 7 * 86_400_000 && c.postUrl)
    .sort((a, b) => a.t - b.t);
}
