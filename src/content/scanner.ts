// Watches the feed passively: finds posts, scores them, tracks dwell and the user's own clicks.
// It never clicks, types, or sends anything to LinkedIn / X.
import type { Adapter } from './adapter';
import { send } from '@/lib/messages';
import type { ScoreResult } from '@/lib/engine';
import type { ScrapedPost, Settings } from '@/lib/types';
import { getState, setState, subscribe, type ContentState, type PanelPost } from './store';
import { frontrowIsDark } from './theme';
import { insertIntoEditor } from './insert';

const ATTR = 'data-frontrow';
const DWELL_MIN = 3;     // seconds before a pause counts as interest
const SKIP_MAX = 0.8;    // seconds: faster than this is a skip

interface Tracked { post: ScrapedPost; el: HTMLElement; result?: ScoreResult; visibleSince: number | null; total: number; dwellSent: boolean; skipSent: boolean }

export function startScanner(adapter: Adapter, settings: Settings) {
  const tracked = new Map<string, Tracked>();
  const byEl = new WeakMap<HTMLElement, string>();

  // The dashboard's "Fetch from my profile" opened this tab and asks what your profile says.
  browser.runtime.onMessage.addListener((msg: any, _sender, reply) => {
    if (msg?.type !== 'profile:read') return;
    // Activity posts load lazily: nudge the page down so they render.
    if (!adapter.ownProfile?.()?.posts.length) window.scrollBy(0, 900);
    reply({ profile: adapter.ownProfile?.() ?? null, path: location.pathname });
    return true;
  });

  // ----- dwell -----
  const io = new IntersectionObserver((entries) => {
    const now = performance.now();
    for (const e of entries) {
      const id = byEl.get(e.target as HTMLElement);
      const t = id ? tracked.get(id) : undefined;
      if (!t) continue;
      if (e.isIntersecting && e.intersectionRatio >= 0.5) {
        t.visibleSince ??= now;
      } else if (t.visibleSince != null) {
        const secs = (now - t.visibleSince) / 1000;
        t.visibleSince = null;
        t.total += secs;
        flushDwell(t, secs);
      }
    }
  }, { threshold: [0, 0.5] });

  function flushDwell(t: Tracked, lastStretch: number) {
    if (getState().paused || t.result?.mine) return;
    if (!t.dwellSent && t.total >= DWELL_MIN) {
      t.dwellSent = true;
      event({ type: 'dwell', postId: t.post.id, seconds: Math.round(t.total * 10) / 10 });
    } else if (!t.skipSent && !t.dwellSent && lastStretch < SKIP_MAX && t.total < SKIP_MAX) {
      t.skipSent = true;
      event({ type: 'skip', postId: t.post.id });
    }
  }

  function event(ev: Parameters<typeof send<'event'>>[0]['event']) {
    send({ type: 'event', event: { platform: adapter.platform, ...ev } }).catch(() => {});
  }

  // ----- on-demand suggestions for the post you're engaging with -----
  let autoPath = '';
  const toPanel = (p: ScrapedPost, r: ScoreResult) => ({
    id: p.id, platform: p.platform, author: p.author, text: p.text, url: p.url, score: r.score, reasons: r.reasons, scraped: p,
  });

  /** Open the drafts panel now. */
  function showPanel(p: PanelPost) {
    setState({ panelOpen: true, post: p });
    send({ type: 'post:focus', postId: p.id, platform: p.platform }).catch(() => {});
  }

  /**
   * You engaged with a post (expanded it, clicked Comment, typed a reply).
   * Quiet mode writes replies in the background and marks the post "replies ready";
   * panel mode opens the drafts panel; off does nothing.
   */
  async function openFor(el: HTMLElement | null, auto = true) {
    if (!el) return;
    const mode = settings.suggestMode ?? (settings.autoSuggest === false ? 'off' : 'quiet');
    if (auto && mode === 'off') return;
    const post = adapter.extract(el);
    if (!post) return;
    post.comments = adapter.comments(el);
    const cur = getState();
    if (cur.panelOpen && cur.post?.id === post.id) {
      // Same post, but comments loaded since: keep them for Regenerate.
      if ((post.comments?.length ?? 0) > (cur.post.scraped?.comments?.length ?? 0)) {
        setState({ post: { ...cur.post, scraped: { ...(cur.post.scraped ?? post), comments: post.comments } } });
      }
      return;
    }
    let r = tracked.get(post.id)?.result;
    try {
      const res = await send({ type: 'posts:seen', posts: [post] });
      r = res[post.id] ?? r;
    } catch { return; }
    if (!r || r.mine) return;
    const p = toPanel(post, r);
    setState({ prepared: { ...getState().prepared, [p.id]: p } });
    if (!auto || mode === 'panel') return showPanel(p);
    // Quiet: nothing is written until you ask (the bar by the comment box, or the badge).
  }

  // Open the panel for whatever the bar by the comment box asks for.
  const openPrepared = (postId: string, ownText: string | null = null) => {
    const p = getState().prepared[postId] ?? (() => {
      const t = tracked.get(postId);
      return t?.result ? toPanel({ ...t.post, comments: adapter.comments(t.el) }, t.result) : undefined;
    })();
    if (!p) return;
    setState({ ownText });
    showPanel(p);
  };
  // Insert a draft into the post's comment/reply box. You still review it and press Post.
  window.addEventListener('frontrow:insert', async (e) => {
    const d = (e as CustomEvent<{ postId: string; text: string; angle?: string; done: (ok: boolean, why?: string) => void }>).detail;
    try {
      const cur = getState().editor;
      let editor = cur && cur.postId === d.postId && cur.el.isConnected ? cur.el : null;
      if (!editor) {
        const t = tracked.get(d.postId);
        const el = t?.el.isConnected ? t.el : null;
        if (!el) return d.done(false, 'Scroll back to the post first.');
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        editor = await adapter.openEditor(el);
      }
      if (!editor) return d.done(false, 'Couldn\u2019t open the comment box. Click Comment on the post, then try again.');
      const ok = await insertIntoEditor(editor, d.text);
      if (ok) event({ type: 'insert', postId: d.postId, text: d.text, angle: d.angle });
      d.done(ok, ok ? undefined : 'Couldn\u2019t insert. Use Copy instead.');
    } catch {
      d.done(false, 'Couldn\u2019t insert. Use Copy instead.');
    }
  });

  window.addEventListener('frontrow:open', (e) => {
    const d = (e as CustomEvent<{ postId: string; ownText?: string }>).detail;
    openPrepared(d.postId, d.ownText ?? null);
  });

  // ----- the comment box you're typing in -----
  document.addEventListener('focusin', (e) => {
    const t = e.target as HTMLElement | null;
    if (!t || !(t.isContentEditable || t.tagName === 'TEXTAREA')) return;
    if (t.closest('[data-frontrow-badge], frontrow-ui')) return;
    const postEl = adapter.postOf(t);
    if (!postEl) return;
    const post = adapter.extract(postEl);
    if (post) setState({ editor: { postId: post.id, el: t } });
    // The comment list loads alongside the box; wait for it so drafts can read what others said.
    setTimeout(() => openFor(postEl), 1200);
  }, true);
  document.addEventListener('focusout', () => {
    setTimeout(() => {
      const ed = getState().editor;
      if (!ed) return;
      const a = document.activeElement;
      // Keep the bar while focus is in the box or on Frontrow's own UI (e.g. you clicked the bar).
      if (a === ed.el || ed.el.contains(a) || a?.tagName.toLowerCase() === 'frontrow-ui') return;
      if (!ed.el.isConnected || !(ed.el.innerText || '').trim()) setState({ editor: null });
    }, 250);
  }, true);

  // ----- scanning -----
  let pending = false;
  function schedule() {
    if (pending || document.hidden) return; // a hidden tab does no work; it catches up when shown
    pending = true;
    // After the page settles, and when the browser is idle, so scrolling never waits for us.
    setTimeout(() => {
      const run = () => { pending = false; scan(); };
      'requestIdleCallback' in window ? requestIdleCallback(run, { timeout: 1500 }) : run();
    }, 800);
  }

  async function scan() {
    const fresh: Tracked[] = [];
    for (const el of adapter.findPosts()) {
      const known = byEl.get(el);
      const post = adapter.extract(el);
      if (!post) continue;
      if (known === post.id) {
        // Re-ingest occasionally so metric history (velocity) grows.
        const t = tracked.get(post.id)!;
        if (t.post.metrics.likes !== post.metrics.likes || t.post.metrics.comments !== post.metrics.comments) {
          t.post = post;
          fresh.push(t);
        }
        continue;
      }
      const t: Tracked = tracked.get(post.id) ?? { post, el, visibleSince: null, total: 0, dwellSent: false, skipSent: false };
      t.el = el;
      t.post = post;
      tracked.set(post.id, t);
      byEl.set(el, post.id);
      el.setAttribute(ATTR, post.id);
      io.observe(el);
      fresh.push(t);
    }
    if (fresh.length) {
      try {
        const results = await send({ type: 'posts:seen', posts: fresh.map((t) => t.post) });
        for (const t of fresh) {
          t.result = results[t.post.id];
          if (t.result) renderBadge(t);
        }
      } catch { /* extension reloaded; ignore */ }
    }
    document.documentElement.setAttribute('data-frontrow-posts', String(tracked.size));
    const prof = adapter.ownProfile?.() ?? null;
    const cur = getState().ownProfile;
    if ((prof?.url ?? null) !== (cur?.url ?? null) || (prof && cur && prof.posts.length !== cur.posts.length)) setState({ ownProfile: prof });
    reportOutcomes();
    const focused = adapter.focusedPost();
    if (focused && autoPath !== location.pathname) {
      autoPath = location.pathname;
      openFor(focused);
    }
    if (getState().ownPage) {
      setState({ ownPostsOnPage: [...tracked.values()].filter((t) => t.el.isConnected && isOwnCandidate(t)).length });
    }
  }

  // ----- "Did it work?": on posts you commented on, report how your comment is doing -----
  const outcomeSentAt = new Map<string, number>();
  function reportOutcomes() {
    for (const t of tracked.values()) {
      if (!t.result?.commented || !t.el.isConnected) continue;
      if (Date.now() - (outcomeSentAt.get(t.post.id) ?? 0) < 60_000) continue;
      const threads = adapter.commentThreads(t.el);
      if (!threads.length) continue; // comments not open on the page: nothing to read
      outcomeSentAt.set(t.post.id, Date.now());
      send({ type: 'outcome:seen', postId: t.post.id, threads }).catch(() => {});
    }
  }

  function isOwnCandidate(t: Tracked) {
    return t.result?.mine || (getState().ownPage && !t.post.authorHandle);
  }

  // ----- badges -----
  function renderBadge(t: Tracked) {
    const r = t.result!;
    t.el.querySelector(':scope [data-frontrow-badge]')?.remove();
    if (r.mine) return;
    const anchor = adapter.badgeAnchor(t.el);
    if (!anchor) return;
    const host = document.createElement('span');
    host.setAttribute('data-frontrow-badge', '');
    host.style.cssText = 'display:inline-flex;margin:4px 0 0 8px;vertical-align:middle;position:relative;z-index:2;';
    const root = host.attachShadow({ mode: 'open' });
    const hot = r.hot;
    root.innerHTML = `
      <style>
        button{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:6px;height:22px;padding:0 9px 0 7px;border-radius:999px;
          font:500 11.5px/1 'Frontrow Plex Sans',-apple-system,BlinkMacSystemFont,system-ui,sans-serif;letter-spacing:0;
          transition:transform .15s ease, background-color .15s ease, box-shadow .15s ease}
        button:hover{transform:translateY(-1px)}
        button:focus-visible{outline:2px solid #D9480F;outline-offset:2px}
        .hot{background:#D9480F;color:#fff;box-shadow:0 1px 0 rgba(0,0,0,.08),0 4px 14px -6px rgba(217,72,15,.6)}
        .hot:hover{background:#C13F0C}
        .cool{background:rgba(134,137,146,.13);color:#4A4D55}
        .cool:hover{background:rgba(134,137,146,.22);color:#16171A}
        .n{font:500 11px/1 'Frontrow Plex Mono',ui-monospace,'SF Mono',Menlo,monospace;font-variant-numeric:tabular-nums}
        .dot{width:6px;height:6px;border-radius:50%;background:currentColor;opacity:.9}
        .dark.cool{background:rgba(236,237,239,.1);color:#A8ABB2}.dark.cool:hover{background:rgba(236,237,239,.16);color:#ECEDEF}
        .dark.hot{background:#FF7A45;color:#1A0B04}
        .ready{box-shadow:0 0 0 2px #D9480F}
        .writing .dot{animation:p 1s ease-in-out infinite}
        @keyframes p{50%{opacity:.25}}
        @media (prefers-reduced-motion: reduce){.writing .dot{animation:none}}
      </style>
      <button class="${hot ? 'hot' : 'cool'}${frontrowIsDark(getState().theme) ? ' dark' : ''}" title="${r.reasons.join(' · ') || 'Draft a comment'}">
        <span class="dot"></span><span class="n">${r.score}</span><span class="l">${hot ? 'Worth a comment' : 'Suggest'}</span>
      </button>`;
    root.querySelector('button')!.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const p = getState().prepared[t.post.id] ?? toPanel({ ...t.post, comments: adapter.comments(t.el) }, r);
      showPanel(p);
    });
    const before = adapter.badgeBefore?.(t.el);
    if (before && before.parentElement === anchor) {
      host.style.margin = '2px 0 6px 16px';
      host.style.display = 'flex';
      host.style.width = 'fit-content';
      anchor.insertBefore(host, before);
    } else anchor.appendChild(host);
    updateBadge(t.post.id);
  }

  // Flip existing badges when you change light/dark.
  let lastTheme = getState().theme;
  subscribe(() => {
    const th = getState().theme;
    if (th === lastTheme) return;
    lastTheme = th;
    const dark = frontrowIsDark(th);
    for (const t of tracked.values()) {
      t.el.querySelector<HTMLElement>('[data-frontrow-badge]')?.shadowRoot?.querySelector('button')?.classList.toggle('dark', dark);
    }
  });

  /** Reflect quiet-mode progress on the post's badge: "Writing replies…" then "2 replies ready". */
  function updateBadge(postId: string) {
    const t = tracked.get(postId);
    const btn = t?.el.querySelector<HTMLElement>('[data-frontrow-badge]')?.shadowRoot?.querySelector('button');
    if (!t?.result || !btn) return;
    const st = getState().ready[postId];
    const label = btn.querySelector('.l')!;
    btn.classList.toggle('writing', st?.state === 'writing');
    btn.classList.toggle('ready', st?.state === 'ready');
    label.textContent = st?.state === 'writing' ? 'Writing replies…'
      : st?.state === 'ready' ? `${st.count} ${st.count === 1 ? 'reply' : 'replies'} ready`
      : t.result.hot ? 'Worth a comment' : 'Suggest';
  }

  // ----- the user's own clicks (likes, comments, reposts...) -----
  document.addEventListener('click', (e) => {
    const target = e.target as Element | null;
    if (!target || target.closest('[data-frontrow-badge]')) return;
    const sig = adapter.classifyClick(target);
    if (!sig) return;
    if (getState().paused) {
      if (sig.type === 'expand' || sig.type === 'open') setTimeout(() => openFor(sig.postEl), 350);
      return;
    }
    let postId = sig.postEl?.getAttribute(ATTR) || undefined;
    if (!postId && sig.postEl) {
      const p = adapter.extract(sig.postEl);
      if (p) { postId = p.id; send({ type: 'posts:seen', posts: [p] }).catch(() => {}); }
    }
    if (sig.type === 'comment' && !sig.text) return;
    event({ type: sig.type, postId, text: sig.text, url: postId ? tracked.get(postId)?.post.url : location.href });
    // Expanding a post or clicking Comment means you're reading it closely: offer drafts.
    if (sig.type === 'expand' || sig.type === 'open') {
      const el = sig.postEl;
      // Clicking Comment loads the comment list; give it a moment so drafts can read it.
      setTimeout(() => openFor(el), sig.type === 'expand' ? 350 : 1200);
    }
  }, true);

  // ----- learn from own pages -----
  async function learnFromPage() {
    const samples = [...tracked.values()]
      .filter((t) => t.el.isConnected && isOwnCandidate(t))
      .map((t) => ({ platform: adapter.platform, kind: 'post' as const, text: t.post.text, source: t.post.url }));
    return send({ type: 'own:samples', samples });
  }

  function checkOwnPage() {
    const own = adapter.isOwnPage(settings);
    if (own !== getState().ownPage) setState({ ownPage: own });
  }

  // Watch the feed itself rather than the whole page (menus, chat, ads and videos change constantly).
  const mo = new MutationObserver(schedule);
  let watched: Element | null = null;
  const watch = () => {
    const root = document.querySelector('main') ?? document.body;
    if (root === watched) return;
    mo.disconnect();
    mo.observe(root, { childList: true, subtree: true });
    watched = root;
  };
  watch();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(); });

  // ----- layout health: you've scrolled a feed but no post could be read -> tell the popup -----
  let scrolls = 0, lastScroll = 0, reported: boolean | null = null;
  addEventListener('scroll', () => { const n = Date.now(); if (n - lastScroll > 400) { scrolls++; lastScroll = n; } }, { passive: true });
  // Only your main feeds always have posts (a search with no results would be a false alarm).
  const onFeed = () => (adapter.platform === 'linkedin' ? /^\/feed\b/.test(location.pathname) : /^\/home\b/.test(location.pathname));
  setInterval(() => {
    if (document.hidden || !onFeed()) return;
    const ok = tracked.size > 0;
    if (!ok && scrolls < 4) return; // not enough scrolling yet to judge
    if (ok === reported) return;
    reported = ok;
    document.documentElement.setAttribute('data-frontrow-health', ok ? 'ok' : 'cant-read-posts');
    send({ type: 'health:report', platform: adapter.platform, ok, path: location.pathname }).catch(() => {});
  }, 15_000);
  let lastPath = location.pathname;
  setInterval(() => {
    if (document.hidden) return;
    if (location.pathname !== lastPath) { lastPath = location.pathname; checkOwnPage(); schedule(); }
    if (!watched?.isConnected) watch(); // the site swapped its main area (page change)
  }, 1000);
  checkOwnPage();
  scan();

  return { learnFromPage, updateSettings(s: Settings) { settings = s; checkOwnPage(); } };
}
