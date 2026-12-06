import type { EventType, OwnProfile, Platform, PostComment, ScrapedPost, Settings } from '@/lib/types';
import type { CommentThread } from '@/lib/results';

export interface ClickSignal {
  type: Extract<EventType, 'like' | 'comment' | 'repost' | 'save' | 'expand' | 'open'>;
  postEl: HTMLElement | null;
  /** For comments: the text the user is submitting. */
  text?: string;
}

/** Everything that depends on a site's markup lives behind this interface. */
export interface Adapter {
  platform: Platform;
  /** Every top-level post card currently in the page. */
  findPosts(): HTMLElement[];
  /** The post card that contains an element (a clicked button, a focused editor). */
  postOf(el: Element): HTMLElement | null;
  extract(el: HTMLElement): ScrapedPost | null;
  /** Where to insert the score badge inside a post. */
  badgeAnchor(el: HTMLElement): Element | null;
  /** Optional: insert the badge before this child of the anchor instead of appending. */
  badgeBefore?(el: HTMLElement): Element | null;
  /** Other people's comments currently visible on a post, most-liked first. */
  comments(el: HTMLElement): PostComment[];
  /** Top-level comments with what's visible about their replies ("Did it work?"). */
  commentThreads(el: HTMLElement): CommentThread[];
  /** Open the post's comment/reply box (as if you clicked Comment/Reply) and return the editor. */
  openEditor(el: HTMLElement): Promise<HTMLElement | null>;
  /** On your own profile page: name, headline/bio, about and recent posts. Null on any other page. */
  ownProfile?(): OwnProfile | null;
  /** Your own handle, if the site shows it (used only to recognise your own posts). */
  ownHandle?(): string | null;
  /** On a single-post page, the post being viewed. */
  focusedPost(): HTMLElement | null;
  classifyClick(target: Element): ClickSignal | null;
  /** True on the user's own profile / activity pages (where "Learn my voice" is offered). */
  isOwnPage(s: Settings): boolean;
}

// ---------- helpers shared by adapters ----------

export function txt(el: Element | null | undefined): string {
  return ((el as HTMLElement | null)?.innerText || el?.textContent || '').replace(/\s+\n/g, '\n').trim();
}

/** "1,204" / "1.2K" / "3M" / "12 reactions" -> number */
export function parseCount(s: string | null | undefined): number {
  if (!s) return 0;
  const m = s.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*([KkMm])?/);
  if (!m) return 0;
  const n = parseFloat(m[1]);
  const mult = m[2] ? (m[2].toLowerCase() === 'k' ? 1e3 : 1e6) : 1;
  return Math.round(n * mult);
}

/** LinkedIn-style relative time: "Just now", "15m", "2h", "3d", "1w", "2mo", "1yr". */
export function parseRelative(s: string, now = Date.now()): number | null {
  const t = s.toLowerCase();
  if (/just now|now\b/.test(t)) return now;
  const m = t.match(/(\d+)\s*(s|m|min|h|hr|d|w|mo|y|yr)\b/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  const unit: Record<string, number> = {
    s: 1e3, m: 6e4, min: 6e4, h: 3.6e6, hr: 3.6e6, d: 8.64e7, w: 6.048e8, mo: 2.592e9, y: 3.1536e10, yr: 3.1536e10,
  };
  return now - n * unit[m[2]];
}
