import type { Adapter, ClickSignal } from './adapter';
import { parseCount, txt } from './adapter';
import type { ScrapedPost } from '@/lib/types';
import { xHandle } from '@/lib/identity';
import { waitFor } from './insert';

const SEL = {
  post: 'article[data-testid="tweet"]',
  text: '[data-testid="tweetText"]',
  userName: '[data-testid="User-Name"]',
  reply: '[data-testid="reply"]',
  like: '[data-testid="like"], [data-testid="unlike"]',
  retweet: '[data-testid="retweet"], [data-testid="unretweet"]',
};

function statusLink(el: HTMLElement): HTMLAnchorElement | null {
  // The timestamp link is the canonical permalink.
  return (el.querySelector('time')?.closest('a') as HTMLAnchorElement | null)
    ?? el.querySelector<HTMLAnchorElement>('a[href*="/status/"]');
}

function countFrom(el: Element | null): number {
  if (!el) return 0;
  return parseCount(el.getAttribute('aria-label') || txt(el));
}

/** The post a reply box belongs to: in a reply modal, or the focused post on a status page. */
function replyContext(btn: Element): HTMLElement | null {
  const dialog = btn.closest('[role="dialog"]');
  if (dialog) return dialog.querySelector<HTMLElement>(SEL.post);
  const id = location.pathname.match(/\/status\/(\d+)/)?.[1];
  if (!id) return null;
  return [...document.querySelectorAll<HTMLElement>(SEL.post)]
    .find((a) => statusLink(a)?.getAttribute('href')?.includes(`/status/${id}`)) ?? null;
}

export const x: Adapter = {
  platform: 'x',
  findPosts: () => [...document.querySelectorAll<HTMLElement>(SEL.post)],
  postOf(el) {
    const dialog = el.closest('[role="dialog"]');
    if (dialog && el.closest('[data-testid^="tweetTextarea"], [contenteditable="true"]')) return dialog.querySelector<HTMLElement>(SEL.post);
    const own = el.closest<HTMLElement>(SEL.post);
    if (own) return own;
    // The inline reply box on a status page belongs to the focused post.
    return el.closest('[data-testid^="tweetTextarea"], [contenteditable="true"]') ? replyContext(el) : null;
  },
  comments(el) {
    // Replies are only on a status page: the posts after the focused one.
    if (!/\/status\/\d+/.test(location.pathname)) return [];
    const all = [...document.querySelectorAll<HTMLElement>(SEL.post)];
    const i = all.indexOf(el);
    if (i < 0) return [];
    return all.slice(i + 1, i + 15).map((a) => ({
      author: txt(a.querySelector(SEL.userName)?.querySelector('span')),
      text: txt(a.querySelector(SEL.text)).slice(0, 600),
      likes: countFrom(a.querySelector(SEL.like)),
    })).filter((c) => c.text.length >= 8).sort((a, b) => b.likes - a.likes).slice(0, 8);
  },
  async openEditor(el) {
    // On the post's own page the reply box is inline; elsewhere Reply opens a dialog.
    const own = replyContext(document.body);
    if (own === el) {
      const inline = document.querySelector<HTMLElement>('[data-testid="tweetTextarea_0"][contenteditable="true"], [data-testid="tweetTextarea_0"] [contenteditable="true"]');
      if (inline) return inline;
    }
    el.querySelector<HTMLElement>(SEL.reply)?.click();
    return waitFor(() => document.querySelector<HTMLElement>('[role="dialog"] [data-testid="tweetTextarea_0"][contenteditable="true"], [role="dialog"] [data-testid="tweetTextarea_0"] [contenteditable="true"]'), 4000);
  },
  ownProfile() {
    const me = x.ownHandle?.()?.toLowerCase();
    const page = location.pathname.split('/')[1]?.toLowerCase();
    if (!me || page !== me || location.pathname.split('/').length > 3) return null; // your profile's main tab only
    const name = txt(document.querySelector('[data-testid="UserName"] span'));
    const bio = txt(document.querySelector('[data-testid="UserDescription"]'));
    const posts = [...document.querySelectorAll<HTMLElement>(SEL.post)]
      .filter((a) => (statusLink(a)?.getAttribute('href') || '').split('/')[1]?.toLowerCase() === me)
      .map((a) => txt(a.querySelector(SEL.text))).filter((t) => t.length >= 30).slice(0, 6);
    if (!name) return null;
    return { platform: 'x' as const, url: location.href.split('?')[0], handle: me, name, headline: bio, about: '', posts };
  },
  ownHandle() {
    const txt = document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]')?.textContent || '';
    return txt.match(/@([A-Za-z0-9_]{1,15})/)?.[1] ?? null;
  },
  commentThreads(el) {
    // Replies are only visible on the post's own page: every post below it is a reply in the conversation.
    if (!/\/status\/\d+/.test(location.pathname)) return [];
    const all = [...document.querySelectorAll<HTMLElement>(SEL.post)];
    const i = all.indexOf(el);
    if (i < 0) return [];
    const handleOf = (a: HTMLElement) => (statusLink(a)?.getAttribute('href') || '').split('/')[1]?.toLowerCase() || '';
    const rest = all.slice(i + 1);
    return rest.map((a, k) => {
      const handle = handleOf(a);
      // People answering this reply: later posts that mention its author ("Replying to @handle").
      const repliers = rest.slice(k + 1)
        .filter((b) => handle && (txt(b).toLowerCase().includes(`@${handle}`)))
        .map(handleOf).filter((h) => h && h !== handle);
      return {
        author: txt(a.querySelector(SEL.userName)?.querySelector('span')),
        handle,
        text: txt(a.querySelector(SEL.text)),
        likes: countFrom(a.querySelector(SEL.like)),
        replies: countFrom(a.querySelector(SEL.reply)),
        repliers,
      };
    }).filter((c) => c.text.length >= 2);
  },
  focusedPost() {
    return /\/status\/\d+/.test(location.pathname) ? replyContext(document.body) : null;
  },

  extract(el): ScrapedPost | null {
    const link = statusLink(el);
    const href = link?.getAttribute('href') || '';
    const m = href.match(/^\/([^/]+)\/status\/(\d+)/);
    if (!m) return null;
    const text = txt(el.querySelector(SEL.text));
    if (text.length < 10) return null;
    // Ads: no timestamp (every real post has one), or an "Ad"/"Promoted" label.
    // (Not "placementTracking": X also uses it around videos, which would hide real posts.)
    if (!el.querySelector('time')) return null;
    if ([...el.querySelectorAll('span')].some((s) => /^(Ad|Promoted)$/.test(s.textContent?.trim() || ''))) return null;
    const nameBlock = el.querySelector(SEL.userName);
    const dt = el.querySelector('time')?.getAttribute('datetime');
    return {
      id: `x:${m[2]}`,
      platform: 'x',
      url: `https://x.com${href.split('?')[0]}`,
      author: txt(nameBlock?.querySelector('span')) || m[1],
      authorHandle: m[1].toLowerCase(),
      authorHeadline: '',
      text,
      postedAt: dt ? Date.parse(dt) : null,
      metrics: {
        likes: countFrom(el.querySelector(SEL.like)),
        comments: countFrom(el.querySelector(SEL.reply)),
        reposts: countFrom(el.querySelector(SEL.retweet)),
      },
    };
  },

  badgeAnchor(el) {
    return el.querySelector(SEL.userName)?.parentElement ?? null;
  },

  classifyClick(target): ClickSignal | null {
    const btn = target.closest('button, a, [role="button"], [role="link"]');
    if (!btn) return null;
    const testid = btn.getAttribute('data-testid') || '';
    if (testid === 'tweet-text-show-more-link') return { type: 'expand', postEl: btn.closest<HTMLElement>(SEL.post) };
    if (testid === 'tweetButtonInline' || testid === 'tweetButton') {
      const scope = btn.closest('[role="dialog"]') || document;
      const editor = scope.querySelector<HTMLElement>('[data-testid="tweetTextarea_0"]');
      const postEl = replyContext(btn);
      // A new post from the composer (no parent post) is the user's own post, not a comment.
      return postEl ? { type: 'comment', postEl, text: txt(editor) } : null;
    }
    const postEl = btn.closest<HTMLElement>(SEL.post);
    if (!postEl) return null;
    if (testid === 'like') return { type: 'like', postEl };
    if (testid === 'reply') return { type: 'open', postEl };
    if (testid === 'retweet') return { type: 'repost', postEl };
    if (testid === 'bookmark') return { type: 'save', postEl };
    return null;
  },

  isOwnPage(s) {
    const h = xHandle(s);
    return !!h && location.pathname.toLowerCase().split('/')[1] === h;
  },
};
