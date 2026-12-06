import type { Adapter, ClickSignal } from './adapter';
import { parseCount, parseRelative, txt } from './adapter';
import type { OwnProfile, PostComment, ScrapedPost } from '@/lib/types';
import type { CommentThread } from '@/lib/results';
import { linkedinSlug } from '@/lib/identity';
import { waitFor } from './insert';

// LinkedIn ships two feeds: the classic one (data-urn, readable class names) and the newer
// server-driven one (obfuscated classes, componentkey + data-testid). We support both, and fall
// back to a structural guess (a card holding exactly one "Comment" button) if both change again.
const NEW_CARD = '[componentkey^="expanded"][componentkey*="FeedType_"]';
const OLD_CARD = 'div[data-urn^="urn:li:activity:"], div[data-id^="urn:li:activity:"], div[data-urn^="urn:li:aggregate"], div[data-urn^="urn:li:ugcPost:"]';

const SEL = {
  text: '[data-testid="expandable-text-box"], .update-components-text, .feed-shared-update-v2__description, .feed-shared-inline-show-more-text',
  oldAuthor: '.update-components-actor__title span[aria-hidden="true"], .update-components-actor__name span[aria-hidden="true"], .update-components-actor__title',
  oldHeadline: '.update-components-actor__description span[aria-hidden="true"], .update-components-actor__description',
  oldTime: '.update-components-actor__sub-description span[aria-hidden="true"], .update-components-actor__sub-description',
  authorLink: 'a.update-components-actor__meta-link, .update-components-actor a[href*="/in/"], a[href*="/in/"], a[href*="/company/"]',
  menu: 'button[aria-label^="Open control menu for post by "]',
  reactions: 'button[aria-label^="Reaction button state"], .social-details-social-counts__reactions-count',
  commentBtn: 'button[aria-label="Comment"], button[aria-label^="Comment"]',
  repostBtn: 'button[aria-label="Repost"], button[aria-label^="Repost"]',
  oldBadge: '.update-components-actor, .feed-shared-actor',
};

const COMMENT_NODE = '[componentkey*="li:comment:"], .comments-comments-list, article.comments-comment-entity';
/** The post's own text, never a comment's (image-only posts have no body, but their comments do). */
function bodyOf(el: HTMLElement): Element | null {
  return [...el.querySelectorAll(SEL.text)].find((b) => !b.closest(COMMENT_NODE)) ?? null;
}

/** Text of a post/comment body without its own "… more" button. */
function bodyText(box: Element | null): string {
  let t = txt(box);
  const more = txt(box?.querySelector('[data-testid="expandable-text-button"]'));
  if (more && t.endsWith(more)) t = t.slice(0, -more.length);
  return t.replace(/\u2026\s*(see\s*)?more$/i, '').replace(/\u2026$/, '').trim();
}
/** Comment author from its menu button: "View Riley Test\u2019s comment." (older: "View more options for ..."). */
const commentAuthor = (n: Element) =>
  n.querySelector('[aria-label$="\u2019s comment."], [aria-label^="View more options for "]')?.getAttribute('aria-label')
    ?.match(/^View (?:more options for )?(.+?)\u2019s comment/)?.[1] || '';

const isCommentBtn = (b: Element) => /^comment$/i.test((b.getAttribute('aria-label') || '').trim());

/** Every post card currently in the page. */
function findPosts(): HTMLElement[] {
  const found = new Set<HTMLElement>();
  document.querySelectorAll<HTMLElement>(`${NEW_CARD}, ${OLD_CARD}`).forEach((el) => {
    if (!el.parentElement?.closest(`${NEW_CARD}, ${OLD_CARD}`)) found.add(el);
  });
  if (found.size) return [...found];
  // Structural fallback: climb from each Comment button to the largest ancestor holding only it.
  const btns = [...document.querySelectorAll('button')].filter(isCommentBtn);
  for (const b of btns) {
    let card: HTMLElement | null = null;
    for (let n = b.parentElement; n && n !== document.body; n = n.parentElement) {
      if (btns.some((o) => o !== b && n!.contains(o))) break;
      card = n;
    }
    if (card && (card.innerText || '').length > 60) found.add(card);
  }
  return [...found];
}

function postOf(el: Element): HTMLElement | null {
  const direct = el.closest<HTMLElement>(`${NEW_CARD}, ${OLD_CARD}`);
  if (direct) return direct;
  return findPosts().find((p) => p.contains(el)) ?? null;
}

function handleFromHref(href: string | null): string {
  if (!href) return '';
  const m = href.match(/\/(in|company)\/([^/?#]+)/);
  return m ? decodeURIComponent(m[2]).toLowerCase() : '';
}

/** Stable id: the activity URN when present, otherwise a hash of author + opening text. */
function idFor(el: HTMLElement, author: string, text: string): { id: string; urn: string | null; linkUrn?: string | null } {
  const attr = el.getAttribute('data-urn') || el.getAttribute('data-id');
  const urn = attr?.match(/urn:li:\w+:\d+/)?.[0]
    ?? el.querySelector('a[href*="urn:li:activity:"]')?.getAttribute('href')?.match(/urn:li:activity:\d+/)?.[0]
    ?? null;
  if (urn) return { id: `li:${urn.split(':').pop()}`, urn };
  // The new feed has no post URN, but an open comment list carries it: comment:(activity:123,...).
  const fromComment = el.querySelector('[componentkey*="li:comment:(activity:"]')?.getAttribute('componentkey')?.match(/activity:(\d+)/)?.[1];
  let h = 2166136261;
  for (const ch of `${author}|${text.slice(0, 160)}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return { id: `li:h${(h >>> 0).toString(36)}`, urn: null, linkUrn: fromComment ? `urn:li:activity:${fromComment}` : null };
}

/** The short lines above the post body in the new feed: name, "• 1st", headline, "2h •". */
function headerLines(el: HTMLElement, body: Element | null): string[] {
  const out: string[] = [];
  for (const p of el.querySelectorAll('p')) {
    if (body && (p.contains(body) || body.contains(p) || (body.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING))) break;
    const t = txt(p).replace(/\s+/g, ' ').trim();
    if (t) out.push(t);
    if (out.length >= 6) break;
  }
  return out;
}

/** The small box holding both this button and a comment editor (within a few levels), or null.
 *  A comment's own "Reply" link isn't next to an editor, so it doesn't count as sending a comment. */
function nearEditor(btn: Element): Element | null {
  let el: Element | null = btn.parentElement;
  for (let i = 0; el && i < 6; i++, el = el.parentElement) {
    if (el.querySelector('[contenteditable="true"]')) return el;
  }
  return null;
}

export const linkedin: Adapter = {
  platform: 'linkedin',
  findPosts,
  postOf,

  extract(el): ScrapedPost | null {
    const body = bodyOf(el);
    let text = bodyText(body);
    if (!text) {
      const blocks = [...el.querySelectorAll<HTMLElement>('span[dir="ltr"], div[dir="ltr"]')].map((b) => txt(b));
      text = blocks.sort((a, b) => b.length - a.length)[0] || '';
    }
    text = text.replace(/…\s*(see\s*)?more$/i, '').trim();
    if (text.length < 20) return null; // not rendered yet, or an image-only post

    const lines = headerLines(el, body);
    if (lines.some((l) => /^promoted\b/i.test(l))) return null; // ads
    const menuName = el.querySelector(SEL.menu)?.getAttribute('aria-label')?.replace('Open control menu for post by ', '').trim();
    const linkEl = el.querySelector<HTMLAnchorElement>(SEL.authorLink);
    const author = txt(el.querySelector(SEL.oldAuthor)).split('\n')[0] || menuName || lines[0] || txt(linkEl).split('\n')[0] || '';
    const timeLine = txt(el.querySelector(SEL.oldTime)).split('•')[0] || lines.find((l) => /^\d+\s*(s|m|h|d|w|mo|yr)\b/i.test(l))?.split('•')[0] || '';
    const headline = txt(el.querySelector(SEL.oldHeadline)).split('\n')[0]
      || lines.find((l, i) => i > 0 && l.length > 12 && !/^•|^\d+\s*(s|m|h|d|w|mo|yr)\b/i.test(l) && l !== author) || '';
    const handle = handleFromHref(linkEl?.getAttribute('href') ?? null);
    const { id, urn, linkUrn } = idFor(el, author, text);
    const url = urn || linkUrn
      ? `https://www.linkedin.com/feed/update/${urn || linkUrn}/`
      : /\/feed\/update\/|\/posts\//.test(location.pathname)
        ? location.href.split('?')[0]
        : handle ? `https://www.linkedin.com/in/${handle}/recent-activity/all/` : location.href;

    const countOf = (sel: string) => {
      const b = el.querySelector(sel);
      return parseCount(txt(b)) || parseCount(b?.getAttribute('aria-label'));
    };
    return {
      id,
      platform: 'linkedin',
      url,
      author,
      authorHandle: handle,
      authorHeadline: headline,
      text,
      postedAt: timeLine ? parseRelative(timeLine) : null,
      metrics: {
        likes: countOf(SEL.reactions),
        comments: countOf(SEL.commentBtn) || parseCount(txt(el.querySelector('.social-details-social-counts__comments'))),
        reposts: countOf(SEL.repostBtn),
      },
    };
  },

  badgeAnchor(el) {
    const old = el.querySelector(SEL.oldBadge);
    if (old) return old;
    // New feed: put the badge on its own line just above the post body.
    const body = bodyOf(el);
    return body?.parentElement?.parentElement ?? null;
  },
  badgeBefore(el) {
    const body = bodyOf(el);
    return el.querySelector(SEL.oldBadge) ? null : body?.parentElement ?? null;
  },

  classifyClick(target): ClickSignal | null {
    const btn = target.closest('button, a[role="button"]');
    if (!btn) return null;
    const postEl = postOf(btn);
    const label = (btn.getAttribute('aria-label') || '').toLowerCase();
    const testid = btn.getAttribute('data-testid') || '';
    const cls = btn.className?.toString() || '';
    const label2 = txt(btn).toLowerCase().trim();

    if (testid === 'expandable-text-button' || cls.includes('see-more') || /…\s*more|see more/.test(label2) || /see more/.test(label)) return { type: 'expand', postEl };
    if (cls.includes('comments-comment-box__submit-button') || (btn.closest('form, .comments-comment-box, .comments-comment-texteditor') && /^(post|comment|reply)$/.test(label2))
      // New feed: the submit button is a plain "Comment" button with no aria-label
      // (the action-bar Comment button has aria-label="Comment" and shows the count).
      || (postEl && !label && /^(post|comment|reply)$/.test(label2) && nearEditor(btn))) {
      const box = btn.closest('form, .comments-comment-box, .comments-comment-texteditor') || nearEditor(btn) || postEl;
      const editor = box?.querySelector<HTMLElement>('.ql-editor, [contenteditable="true"]');
      return { type: 'comment', postEl, text: txt(editor) };
    }
    if (!postEl) return null;
    if (label === 'comment') return { type: 'open', postEl };
    if (/^reaction button state: no reaction|react like|^like\b/.test(label) || cls.includes('react-button__trigger')) {
      return btn.getAttribute('aria-pressed') === 'true' ? null : { type: 'like', postEl };
    }
    if (/^repost/.test(label) || /^repost$/.test(label2)) return { type: 'repost', postEl };
    if (/^save\b/.test(label) || /^save$/.test(label2)) return { type: 'save', postEl };
    return null;
  },

  ownProfile(): OwnProfile | null {
    if (!/^\/in\/[^/]+\/?$/.test(location.pathname)) return null;
    const sections = [...document.querySelectorAll('main section')];
    const titled = (t: string) => sections.find((s) => txt(s.querySelector('h2')) === t);
    // Only your own profile has the "Analytics: Private to you" section.
    if (!/private to you/i.test(txt(titled('Analytics')))) return null;
    const top = sections.find((s) => s.querySelector('h2') && s.querySelector('p') && !['About', 'Activity', 'Analytics', 'Featured'].includes(txt(s.querySelector('h2'))));
    const name = txt(top?.querySelector('h2'));
    const headline = [...(top?.querySelectorAll('p') || [])].map((x) => txt(x)).find((t) => t.length >= 15 && t !== name) || '';
    const about = bodyText(titled('About')?.querySelector('[data-testid="expandable-text-box"]') ?? null);
    const posts = [...new Set([...(titled('Activity')?.querySelectorAll('[data-testid="expandable-text-box"]') || [])].map((b) => bodyText(b)))]
      .filter((t) => t.length >= 40).slice(0, 6);
    if (!name) return null;
    return { platform: 'linkedin', url: location.href.split('?')[0], name, headline, about, posts };
  },

  commentThreads(el) {
    const out: CommentThread[] = [];
    const authorOf = commentAuthor;
    const textOf = (n: Element) => bodyText(n.querySelector('[data-testid="expandable-text-box"]'));
    // Each top-level comment is a "replaceableComment" holding the comment itself and any expanded replies.
    for (const box of el.querySelectorAll<HTMLElement>('[componentkey^="replaceableComment_urn:li:comment:"]')) {
      if (box.parentElement?.closest('[componentkey^="replaceableComment_urn:li:comment:"]')) continue; // a reply, handled by its parent
      const refs = [...box.querySelectorAll('[componentkey^="CommentComponentReference_urn:li:comment:"]')];
      const own = refs[0];
      if (!own) continue;
      const text = textOf(own);
      if (text.length < 4) continue;
      const likesLine = [...own.querySelectorAll('p, span, button')].map((e) => txt(e)).find((t) => /^\d[\d,.]*[KkMm]?\s+reactions?$/i.test(t));
      const shown = [...box.querySelectorAll('button, span, a, p')].map((e) => txt(e)).find((t) => /^\d+\s+repl(y|ies)$/i.test(t));
      const repliers = refs.slice(1).map(authorOf).filter(Boolean);
      out.push({ author: authorOf(own), text, likes: parseCount(likesLine), replies: Math.max(parseCount(shown), repliers.length), repliers });
    }
    return out;
  },

  async openEditor(el) {
    const existing = el.querySelector<HTMLElement>('[contenteditable="true"]');
    if (existing) return existing;
    el.querySelector<HTMLElement>(SEL.commentBtn)?.click();
    return waitFor(() => el.querySelector<HTMLElement>('[contenteditable="true"]'));
  },

  comments(el) {
    const out: PostComment[] = [];
    const nodes = el.querySelectorAll<HTMLElement>('[componentkey^="CommentComponentReference_urn:li:comment:"], article.comments-comment-entity, article.comments-comment-item');
    for (const n of nodes) {
      const text = bodyText(n.querySelector('[data-testid="expandable-text-box"], .comments-comment-item__main-content, .update-components-text'));
      if (text.length < 8) continue;
      const author = commentAuthor(n)
        || txt(n.querySelector('.comments-comment-meta__description-title, .comments-post-meta__name-text')).split('\n')[0] || '';
      const likesLine = [...n.querySelectorAll('p, span, button')].map((e) => txt(e)).find((t) => /^\d[\d,.]*[KkMm]?\s+reactions?$/i.test(t));
      out.push({ author, text: text.slice(0, 600), likes: parseCount(likesLine) });
    }
    return out.sort((a, b) => b.likes - a.likes).slice(0, 8);
  },

  focusedPost() {
    if (!/^\/(feed\/update|posts)\//.test(location.pathname)) return null;
    return findPosts()[0] ?? null;
  },

  isOwnPage(s) {
    const slug = linkedinSlug(s);
    return !!slug && decodeURIComponent(location.pathname).toLowerCase().startsWith(`/in/${slug}`);
  },
};
