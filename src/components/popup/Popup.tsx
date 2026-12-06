import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, ChevronDown, Copy, Check, LayoutDashboard, PenLine, RotateCcw, Sparkles, X as XIcon } from 'lucide-react';
import { db } from '@/lib/db';
import { todayKey } from '@/lib/engine';
import { send, stream } from '@/lib/messages';
import { aiStatus, type AIStatus } from '@/lib/ai';
import type { Draft, Platform, PostIdea, StoredPost } from '@/lib/types';
import { Logo } from '@/components/Logo';
import { Composer } from '@/components/Composer';
import { ThemeToggle } from '@/components/ThemeToggle';
import { GoalStrip } from '@/components/Goals';
import { DraftActions } from '@/components/DraftActions';
import { PlatformMark, Toggle, cx } from '@/components/dashboard/ui';
import { useSettings, timeAgo } from '@/components/dashboard/hooks';

const SITES: Record<Platform, { label: string; home: string; compose: (t: string) => string; match: RegExp }> = {
  linkedin: {
    label: 'LinkedIn',
    home: 'https://www.linkedin.com/feed/',
    compose: () => 'https://www.linkedin.com/feed/?shareActive=true',
    match: /^https:\/\/www\.linkedin\.com\//,
  },
  x: {
    label: 'X',
    home: 'https://x.com/home',
    compose: (t) => `https://x.com/intent/post?text=${encodeURIComponent(t.split('\n\n---\n\n')[0].slice(0, 280))}`,
    match: /^https:\/\/(x|twitter)\.com\//,
  },
};

const DAY = 86_400_000;

function openTab(url: string) {
  browser.tabs.create({ url });
  window.close();
}

export function Popup() {
  const [settings, save, loaded] = useSettings();
  const [tab, setTab] = useState<Platform>('linkedin');
  // Reported by the page script when you've scrolled a feed but no post could be read (last 24 h).
  const health = useLiveQuery(async () => (await db.kv.get('health'))?.value as Record<string, { ok: boolean; t: number }> | undefined, []);
  const broken = !!health?.[tab] && health[tab].ok === false && Date.now() - health[tab].t < 86_400_000;
  const [activeUrl, setActiveUrl] = useState('');
  const [status, setStatus] = useState<AIStatus | null>(null);

  // Open on the tab for the site you're looking at.
  useEffect(() => {
    browser.tabs.query({ active: true, currentWindow: true }).then(([t]) => {
      const url = t?.url || '';
      setActiveUrl(url);
      if (SITES.x.match.test(url)) setTab('x');
    });
  }, []);

  useEffect(() => {
    if (loaded) aiStatus(settings).then(setStatus);
  }, [loaded, settings.provider, settings.chatModel]);

  const counts = useLiveQuery(async () => {
    const recent = await db.posts.where('lastSeen').above(Date.now() - 2 * DAY).toArray();
    const hot = (p: Platform) => recent.filter((r) => r.platform === p && !r.mine && !r.dismissed && !r.commented && r.score >= settings.hotThreshold).length;
    return { linkedin: hot('linkedin'), x: hot('x') };
  }, [settings.hotThreshold]);

  if (!loaded) return <div className="h-[560px] w-[400px] bg-paper" />;

  if (!settings.onboarded) {
    return (
      <div className="grid w-[400px] gap-5 bg-paper p-6">
        <Logo />
        <div>
          <h1 className="font-display text-[20px] leading-tight">Let's set up your desk</h1>
          <p className="mt-2 text-[13px] leading-relaxed text-ink-2">Two minutes: your niche, your profiles and your tone. Everything stays on this Mac.</p>
        </div>
        <button onClick={() => send({ type: 'dashboard:open', hash: 'welcome' }).then(() => window.close())} className="h-10 rounded-[10px] bg-ink text-[13px] font-medium text-paper">
          Start setup
        </button>
      </div>
    );
  }

  const onSite = SITES[tab].match.test(activeUrl);

  return (
    <div className="flex h-[580px] w-[400px] flex-col bg-paper text-ink">
      {/* Header */}
      <header className="flex items-center gap-3 px-4 pt-4 pb-3">
        <Logo size={22} />
        <span
          className="ml-auto inline-flex h-6 items-center gap-1.5 rounded-full border border-rule bg-surface px-2 font-mono text-[10.5px] text-ink-2"
          title={status?.ok ? `Writing with ${status.chatModel}` : status?.error || 'Checking AI'}
        >
          <span className={cx('size-1.5 rounded-full', !status ? 'bg-ink-3' : status.ok ? 'bg-moss' : 'bg-err')} />
          {status?.ok ? status.chatModel?.split(':')[0] : status ? 'AI off' : '…'}
        </span>
        <ThemeToggle settingsTheme={loaded ? settings.theme : undefined} />
        <button
          onClick={() => send({ type: 'dashboard:open' }).then(() => window.close())}
          className="inline-grid size-8 place-items-center rounded-[9px] text-ink-2 transition-colors hover:bg-sunk hover:text-ink"
          title="Open dashboard"
          aria-label="Open dashboard"
        >
          <LayoutDashboard size={16} />
        </button>
      </header>

      {/* Tabs */}
      <div className="px-4">
        <div className="grid grid-cols-2 rounded-[12px] border border-rule bg-sunk p-1" role="tablist">
          {(['linkedin', 'x'] as const).map((p) => {
            const active = tab === p;
            const n = counts?.[p] ?? 0;
            return (
              <button
                key={p}
                role="tab"
                aria-selected={active}
                onClick={() => setTab(p)}
                className={cx('relative flex h-9 items-center justify-center gap-2 rounded-[9px] text-[13px] font-medium transition-colors', active ? 'text-ink' : 'text-ink-3 hover:text-ink-2')}
              >
                {active && (
                  <motion.span layoutId="popup-tab" className="absolute inset-0 rounded-[9px] bg-surface shadow-[0_1px_2px_rgba(0,0,0,.06),0_0_0_1px_var(--color-rule)]" transition={{ type: 'spring', stiffness: 520, damping: 40 }} />
                )}
                <span className="relative"><PlatformMark platform={p} size={16} /></span>
                <span className="relative">{SITES[p].label}</span>
                {n > 0 && <span className="relative rounded-full bg-ember px-1.5 py-px font-mono text-[10px] text-ember-ink tabular">{n}</span>}
              </button>
            );
          })}
        </div>
      </div>

      {/* Body */}
      <div className="mt-3 min-h-0 flex-1 overflow-y-auto px-4 pb-3">
        <AnimatePresence mode="wait">
          <motion.div
            key={tab}
            initial={{ opacity: 0, x: tab === 'x' ? 8 : -8 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="grid gap-5"
          >
            {!onSite && (
              <button onClick={() => openTab(SITES[tab].home)} className="group flex items-center justify-between rounded-[12px] border border-dashed border-rule px-3.5 py-2.5 text-left text-[12.5px] text-ink-2 transition-colors hover:border-ink-3 hover:text-ink">
                <span>Scroll your {SITES[tab].label} feed to find conversations</span>
                <ArrowUpRight size={14} className="transition-transform group-hover:-translate-y-px group-hover:translate-x-px" />
              </button>
            )}
            {settings.onboarded && <GoalStrip settings={settings} platform={tab} />}
            {broken && (
              <div role="alert" className="rounded-[12px] border border-err/40 bg-err-soft/40 px-3.5 py-3 text-[12.5px] leading-relaxed">
                <div className="font-medium text-err">Frontrow can't read posts on {SITES[tab].label} right now</div>
                <div className="mt-0.5 text-ink-2">The site may have changed its layout, so badges and drafts won't appear. Write a post and your ideas still work.</div>
              </div>
            )}
            <CommentsBlock platform={tab} threshold={settings.hotThreshold} />
            <section>
              <BlockHead title="Write a post" />
              <Composer platform={tab} compact aiOk={!!status?.ok} />
            </section>
            <IdeasBlock platform={tab} aiOk={!!status?.ok} />
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Footer */}
      <footer className="flex items-center gap-3 border-t border-rule px-4 py-3">
        <Toggle checked={!settings.paused} onChange={(on) => save({ paused: !on })} label="Learn from my scrolling" />
        <div className="leading-tight">
          <div className="text-[12.5px] font-medium">{settings.paused ? 'Learning paused' : 'Learning from your feed'}</div>
          <div className="text-[11px] text-ink-3">Stored only on this Mac</div>
        </div>
      </footer>
    </div>
  );
}

function BlockHead({ title, aside }: { title: string; aside?: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between">
      <h2 className="kicker">{title}</h2>
      {aside}
    </div>
  );
}

function CopyBtn({ text, onCopied, small }: { text: string; onCopied?: () => void; small?: boolean }) {
  const [done, setDone] = useState(false);
  return (
    <button
      onClick={async () => { await navigator.clipboard.writeText(text); setDone(true); onCopied?.(); setTimeout(() => setDone(false), 1400); }}
      className={cx('inline-flex items-center gap-1.5 rounded-[8px] font-medium transition-colors', small ? 'h-7 px-2.5 text-[12px]' : 'h-8 px-3 text-[12.5px]', done ? 'bg-ember text-ember-ink' : 'bg-ink text-paper hover:opacity-90')}
    >
      {done ? <Check size={13} /> : <Copy size={13} />} {done ? 'Copied' : 'Copy'}
    </button>
  );
}

function IdeasBlock({ platform, aiOk }: { platform: Platform; aiOk: boolean }) {
  const row = useLiveQuery(() => db.suggestions.get(`ideas:${todayKey()}`), [], null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ideas = (row?.ideas || []).filter((i) => i.platform === platform);

  async function generate(regenerate: boolean) {
    setBusy(true);
    setError(null);
    try { await send({ type: 'ideas:generate', regenerate }); } catch (e: any) { setError(e.message); }
    setBusy(false);
  }

  return (
    <section>
      <BlockHead
        title="Post ideas for today"
        aside={row?.ideas?.length ? (
          <button onClick={() => generate(true)} disabled={busy || !aiOk} className="inline-flex items-center gap-1 text-[11.5px] text-ink-3 hover:text-ink disabled:opacity-40">
            <RotateCcw size={11} className={cx(busy && 'animate-spin')} /> New
          </button>
        ) : null}
      />
      {busy && !ideas.length && (
        <div className="grid gap-2 rounded-[12px] border border-rule bg-surface p-3.5">
          <div className="skeleton h-3 w-4/5" /><div className="skeleton h-3 w-3/5" />
          <p className="mt-1 text-[11.5px] text-ink-3">Writing on your Mac — about a minute. You can close this; it keeps going.</p>
        </div>
      )}
      {error && <p className="mb-2 text-[12px] text-err">{error}</p>}
      {!busy && !ideas.length && (
        <button
          onClick={() => generate(false)}
          disabled={!aiOk}
          className="flex w-full items-center gap-3 rounded-[12px] border border-rule bg-surface px-3.5 py-3 text-left transition-colors hover:border-ink-3 disabled:opacity-50"
        >
          <span className="inline-grid size-8 place-items-center rounded-[9px] bg-ember-soft text-ember"><Sparkles size={15} /></span>
          <span>
            <span className="block text-[13px] font-medium">Write today's ideas</span>
            <span className="block text-[11.5px] text-ink-3">{aiOk ? 'From your niche, feed and trends' : 'Start Ollama to enable'}</span>
          </span>
        </button>
      )}
      <div className="grid gap-2">
        {ideas.map((idea, i) => <IdeaCard key={`${row?.createdAt}-${i}`} idea={idea} />)}
      </div>
    </section>
  );
}

function IdeaCard({ idea }: { idea: PostIdea }) {
  const [open, setOpen] = useState(false);
  return (
    <article className="rounded-[12px] border border-rule bg-surface">
      <button onClick={() => setOpen(!open)} className="flex w-full items-start gap-3 p-3.5 text-left" aria-expanded={open}>
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.06em] text-ink-3">
            {idea.format}{idea.topic && <><span className="text-rule">/</span><span className="text-ember">{idea.topic}</span></>}
          </div>
          <div className="text-[13.5px] font-medium leading-snug">{idea.hook || idea.body.split('\n')[0]}</div>
        </div>
        <ChevronDown size={15} className={cx('mt-1 shrink-0 text-ink-3 transition-transform', open && 'rotate-180')} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0 }} animate={{ height: 'auto' }} exit={{ height: 0 }} className="overflow-hidden">
            <div className="border-t border-rule px-3.5 pt-3 pb-3.5">
              <p className="max-h-44 overflow-y-auto whitespace-pre-line text-[12.5px] leading-relaxed text-ink-2">{idea.body}</p>
              {idea.whyNow && <p className="mt-2 text-[11.5px] text-ink-3"><span className="font-medium text-ink-2">Why now:</span> {idea.whyNow}</p>}
              <div className="mt-3 flex items-center gap-2">
                <CopyBtn text={idea.body} small />
                <button onClick={() => openTab(SITES[idea.platform].compose(idea.body))} className="inline-flex h-7 items-center gap-1.5 rounded-[8px] border border-rule px-2.5 text-[12px] font-medium hover:border-ink-3">
                  <PenLine size={12} /> Compose
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </article>
  );
}

function CommentsBlock({ platform, threshold }: { platform: Platform; threshold: number }) {
  const data = useLiveQuery(async () => {
    const focus = (await db.kv.get('focusPost'))?.value as { id: string; platform: Platform; t: number } | undefined;
    const current = focus && focus.platform === platform && Date.now() - focus.t < 3 * 3_600_000
      ? await db.posts.get(focus.id) : undefined;
    const rows = await db.posts.where('lastSeen').above(Date.now() - 2 * DAY).toArray();
    const posts = rows
      .filter((p) => p.platform === platform && !p.mine && !p.dismissed && !p.commented && p.id !== current?.id)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);
    return { current, posts };
  }, [platform]);
  const posts = data?.posts;

  return (
    <section className="grid gap-5">
      {data?.current && (
        <div>
          <BlockHead title="The post you just opened" />
          <ul className="grid gap-2">
            <CommentRow key={data.current.id} post={data.current} hot={data.current.score >= threshold} defaultOpen />
          </ul>
        </div>
      )}
      <div>
        <BlockHead title="Worth a comment" />
        {posts && posts.length === 0 && (
          <p className="rounded-[12px] border border-dashed border-rule px-3.5 py-4 text-[12.5px] leading-relaxed text-ink-3">
            Nothing scored yet. On {SITES[platform].label}, tap <b className="font-medium text-ink-2">“… more”</b> or <b className="font-medium text-ink-2">Comment</b> on any post and Frontrow drafts ways to engage. Posts you scroll past show up here.
          </p>
        )}
        <ul className="grid gap-2">
          {posts?.map((p) => <CommentRow key={p.id} post={p} hot={p.score >= threshold} />)}
        </ul>
      </div>
    </section>
  );
}

function CommentRow({ post, hot, defaultOpen = false }: { post: StoredPost; hot: boolean; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const [state, setState] = useState<{ s: 'idle' } | { s: 'loading'; partial: Draft[] } | { s: 'ready'; drafts: Draft[]; complete?: boolean; more?: boolean } | { s: 'error'; msg: string }>({ s: 'idle' });

  async function load(regenerate = false) {
    setState({ s: 'loading', partial: [] });
    try {
      const r = await stream({ kind: 'comment', postId: post.id, regenerate }, (partial) => setState({ s: 'loading', partial }));
      setState({ s: 'ready', drafts: r.drafts, complete: r.complete });
    } catch (e: any) {
      setState({ s: 'error', msg: e.message });
    }
  }

  async function loadMore() {
    if (state.s !== 'ready') return;
    setState({ ...state, more: true });
    try {
      const r = await stream({ kind: 'comment', postId: post.id, mode: 'more' }, (partial) => setState({ s: 'ready', drafts: partial, more: true }));
      setState({ s: 'ready', drafts: r.drafts, complete: true });
    } catch (e: any) {
      setState({ s: 'error', msg: e.message });
    }
  }

  useEffect(() => {
    if (defaultOpen) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <li className={cx('rounded-[12px] border bg-surface transition-colors', open ? 'border-ink-3/60' : 'border-rule')}>
      <div className="flex items-start gap-3 p-3">
        <div className={cx('mt-0.5 w-8 shrink-0 text-center font-mono text-[15px] leading-none tabular', hot ? 'text-ember' : 'text-ink-3')}>
          {post.score}
          <div className="mt-1.5 h-[2px] rounded-full bg-rule"><div className={cx('h-full rounded-full', hot ? 'bg-ember' : 'bg-ink-3')} style={{ width: `${post.score}%` }} /></div>
        </div>
        <button className="min-w-0 flex-1 text-left" onClick={() => { setOpen(!open); if (!open && state.s === 'idle') load(); }} aria-expanded={open}>
          <div className="flex items-center gap-1.5 text-[12.5px]">
            <span className="truncate font-medium">{post.author || 'Unknown'}</span>
            <span className="shrink-0 font-mono text-[10.5px] text-ink-3">{timeAgo(post.postedAt ?? post.firstSeen)}</span>
          </div>
          <p className="mt-0.5 line-clamp-2 text-[12.5px] leading-snug text-ink-2">{post.text}</p>
        </button>
        <div className="flex shrink-0 flex-col gap-1">
          <button onClick={() => openTab(post.url)} className="inline-grid size-7 place-items-center rounded-[7px] text-ink-3 hover:bg-sunk hover:text-ink" title="Open post" aria-label="Open post">
            <ArrowUpRight size={14} />
          </button>
          <button
            onClick={async () => {
              await send({ type: 'event', event: { type: 'dismiss', postId: post.id, platform: post.platform } }).catch(() => {});
              await db.posts.update(post.id, { dismissed: true });
            }}
            className="inline-grid size-7 place-items-center rounded-[7px] text-ink-3 hover:bg-sunk hover:text-ink"
            title="Not for me"
            aria-label="Not for me"
          >
            <XIcon size={13} />
          </button>
        </div>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0 }} animate={{ height: 'auto' }} exit={{ height: 0 }} className="overflow-hidden">
            <div className="grid gap-2 border-t border-rule p-3">
              {state.s === 'loading' && state.partial.map((d, i) => (
                <div key={i} className="rounded-[10px] border border-dashed border-rule p-2.5">
                  <div className="mb-1 font-mono text-[10px] uppercase tracking-[0.06em] text-ink-3">{d.angle}</div>
                  <p className="text-[12.5px] leading-relaxed whitespace-pre-wrap">{d.text}{i === state.partial.length - 1 && <span className="caret" />}</p>
                </div>
              ))}
              {state.s === 'loading' && state.partial.length === 0 && (
                <div className="grid gap-2 py-1"><div className="skeleton h-3 w-11/12" /><div className="skeleton h-3 w-4/5" /><div className="skeleton h-3 w-2/3" />
                  <p className="text-[11.5px] text-ink-3">Writing replies in your voice…</p></div>
              )}
              {state.s === 'error' && <p className="text-[12px] text-err">{state.msg}</p>}
              {state.s === 'ready' && state.drafts.map((d, i) => (
                <PopupDraft key={`${d.angle}-${i}`} draft={d} post={post} />
              ))}
              {state.s === 'ready' && !state.complete && (
                <button onClick={loadMore} disabled={state.more} className="h-7 rounded-[8px] border border-rule text-[11.5px] font-medium text-ink-2 hover:border-ink-3 hover:text-ink disabled:opacity-60">
                  {state.more ? 'Writing more…' : 'More angles'}
                </button>
              )}
              {(state.s === 'ready' || state.s === 'error') && (
                <button onClick={() => load(true)} className="inline-flex items-center gap-1 justify-self-start text-[11.5px] text-ink-3 hover:text-ink">
                  <RotateCcw size={11} /> Regenerate
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
}

function PopupDraft({ draft, post }: { draft: Draft; post: StoredPost }) {
  const [text, setText] = useState(draft.text);
  useEffect(() => setText(draft.text), [draft.text]);
  return (
    <div className="grid gap-2 rounded-[10px] bg-sunk/70 p-2.5">
      <div className="font-mono text-[10px] uppercase tracking-[0.06em] text-ink-3">{draft.angle}</div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={Math.min(6, Math.max(2, Math.ceil(text.length / 46)))}
        aria-label={`${draft.angle} draft`}
        className="w-full resize-none bg-transparent text-[12.5px] leading-relaxed text-ink focus:outline-none"
      />
      <DraftActions compact text={text} setText={setText} angle={draft.angle} postId={post.id} platform={post.platform} />
      <div className="flex justify-end">
        <CopyBtn
          small
          text={text}
          onCopied={() => send({ type: 'event', event: { type: 'copy', postId: post.id, platform: post.platform, text, angle: draft.angle } }).catch(() => {})}
        />
      </div>
    </div>
  );
}
