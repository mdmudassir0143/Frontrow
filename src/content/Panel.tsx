import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { X, Copy, Check, RotateCcw, ExternalLink, Sparkles, ThumbsDown, ThumbsUp, BookOpenText, Pause, Undo2, Wand2, Minus, Maximize2, Sun, Moon, CornerDownLeft } from 'lucide-react';
import { send, stream } from '@/lib/messages';
import { commentAngles, REWRITES, type RewriteAction } from '@/lib/prompts';
import type { Draft, Platform, ScrapedPost } from '@/lib/types';
import { looksFactual, type FactCheck } from '@/lib/factcheck';
import { useDraftTool } from '@/components/draftTool';
import { getState, setState, useContentState } from './store';
import { frontrowIsDark } from './theme';

type Load =
  | { s: 'idle' }
  | { s: 'loading'; partial: Draft[] }
  | { s: 'ready'; drafts: Draft[]; model: string; usedComments: number; complete: boolean; tone?: 'joke' | 'sarcasm' | 'serious' }
  | { s: 'error'; message: string; help?: string };

/** Ask the page script to put a draft into the post's comment box. */
function insertDraft(postId: string, text: string, angle?: string): Promise<{ ok: boolean; why?: string }> {
  return new Promise((res) => window.dispatchEvent(new CustomEvent('frontrow:insert', {
    detail: { postId, text, angle, done: (ok: boolean, why?: string) => res({ ok, why }) },
  })));
}
type OnInsert = (text: string, angle: string) => Promise<{ ok: boolean; why?: string }>;

const REWRITE_LABEL: Record<string, string> = { Natural: 'More human', Shorter: 'Shorter', Warmer: 'Warmer', Funnier: 'Funnier', Expert: 'Expert', Question: '+ Question' };

export function Panel({ learnFromPage }: { learnFromPage: () => Promise<{ added: number }> }) {
  const st = useContentState();
  const reduce = useReducedMotion();
  const [load, setLoad] = useState<Load>({ s: 'idle' });
  const [edited, setEdited] = useState<Record<number, string>>({});
  const [min, setMin] = useState(false);
  const reqId = useRef(0);
  const cancelRef = useRef<AbortController | null>(null);
  /** Stop whatever this panel asked the model for (closing, or moving to another post). */
  const cancelWork = () => { cancelRef.current?.abort(); cancelRef.current = null; };
  const newWork = () => { cancelWork(); cancelRef.current = new AbortController(); return cancelRef.current.signal; };
  const cancelled = (e: any) => e?.code === 'cancelled';

  async function generate(regenerate = false) {
    if (!st.post) return;
    const id = ++reqId.current;
    const signal = newWork();
    setLoad({ s: 'loading', partial: [] });
    setEdited({});
    if (regenerate) send({ type: 'event', event: { type: 'regenerate', postId: st.post.id, platform: st.post.platform } }).catch(() => {});
    try {
      const r = await stream({ kind: 'comment', postId: st.post.id, regenerate, post: st.post.scraped }, (partial) => {
        if (id === reqId.current) setLoad({ s: 'loading', partial });
      }, signal);
      if (id === reqId.current) setLoad({ s: 'ready', drafts: r.drafts, model: r.model, usedComments: r.usedComments ?? 0, complete: !!r.complete, tone: r.tone });
    } catch (e: any) {
      if (id === reqId.current && !cancelled(e)) setLoad({ s: 'error', message: e.message, help: e.help });
    }
  }

  const [moreBusy, setMoreBusy] = useState(false);
  /** Write the remaining angles (question, add, repost...) on top of the quick pair. */
  async function more() {
    if (!st.post || load.s !== 'ready') return;
    const id = reqId.current;
    const signal = newWork();
    setMoreBusy(true);
    try {
      const r = await stream({ kind: 'comment', postId: st.post.id, mode: 'more', post: st.post.scraped }, (partial) => {
        if (id === reqId.current) setLoad((l) => (l.s === 'ready' ? { ...l, drafts: partial } : l));
      }, signal);
      if (id === reqId.current) setLoad({ s: 'ready', drafts: r.drafts, model: r.model, usedComments: r.usedComments ?? 0, complete: true, tone: r.tone });
    } catch (e: any) {
      if (id === reqId.current && !cancelled(e)) setLoad({ s: 'error', message: e.message, help: e.help });
    }
    setMoreBusy(false);
  }

  useEffect(() => {
    setMin(false);
    if (!st.panelOpen) { cancelWork(); setLoad({ s: 'idle' }); return; }
    if (st.post) generate(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.panelOpen, st.post?.id]);

  // Your own text is for this opening only.
  useEffect(() => {
    if (!st.panelOpen && st.ownText != null) setState({ ownText: null });
  }, [st.panelOpen, st.ownText]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setState({ panelOpen: false }); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // After inserting, shrink the panel so the comment box is in view to review and post.
  const onInsert: OnInsert = async (text, angle) => {
    const r = await insertDraft(st.post!.id, text, angle);
    if (r.ok) setMin(true);
    return r;
  };

  function dismiss() {
    if (st.post) send({ type: 'event', event: { type: 'dismiss', postId: st.post.id, platform: st.post.platform } }).catch(() => {});
    setState({ panelOpen: false });
  }

  const slide = reduce ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : { initial: { opacity: 0, x: 24, scale: 0.98 }, animate: { opacity: 1, x: 0, scale: 1 }, exit: { opacity: 0, x: 16, scale: 0.98 } };

  return (
    <>
      <AnimatePresence>
        {st.panelOpen && st.post && (
          <motion.aside
            className={`fr-panel${min ? ' fr-panel--min' : ''}`}
            role="dialog"
            aria-label="Comment suggestions"
            layout
            style={{ borderRadius: min ? 999 : 14 }}
            {...slide}
            transition={{ type: 'spring', stiffness: 420, damping: 36 }}
          >
            {min && (
              <motion.div layout="position" className="fr-mini">
                <button className="fr-mini-open" onClick={() => setMin(false)} aria-label="Expand Frontrow" title="Expand">
                  <Mark />
                  <Maximize2 size={13} className="fr-mini-icon" />
                </button>
                <button className="fr-icon fr-icon--sm" onClick={() => setState({ panelOpen: false })} aria-label="Close"><X size={14} /></button>
              </motion.div>
            )}
            {/* Kept mounted while minimised so edits, your own reply and Undo survive. */}
            <div className="fr-body" hidden={min}>
            <header className="fr-head">
              <span className="fr-mark"><Mark /> Frontrow</span>
              <span className="fr-sep" />
              <span className="fr-score"><b>{st.post.score}</b>/100</span>
              <PanelThemeToggle />
              <button className="fr-icon" onClick={() => setMin(true)} aria-label="Minimise" title="Minimise"><Minus size={16} /></button>
              <button className="fr-icon" onClick={() => setState({ panelOpen: false })} aria-label="Close"><X size={16} /></button>
            </header>

            <section className="fr-context">
              <div className="fr-author">{st.post.author || 'Post'}</div>
              <p className="fr-snippet">{st.post.text}</p>
              {!!st.post.scraped?.comments?.length && (
                <div className="fr-read">Read {st.post.scraped.comments.length} comment{st.post.scraped.comments.length === 1 ? '' : 's'} so yours adds something new</div>
              )}
              {st.post.reasons.length > 0 && (
                <ul className="fr-reasons">{st.post.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
              )}
            </section>

            {!st.onboarded && (
              <div className="fr-note">
                Drafts get much better once Frontrow knows your niche and voice.
                <button className="fr-link" onClick={() => send({ type: 'dashboard:open', hash: 'welcome' })}>Finish setup →</button>
              </div>
            )}

            <section className="fr-drafts" aria-live="polite">
              {st.ownText != null && (
                <OwnReply key={`own-${st.post.id}`} initial={st.ownText} postId={st.post.id} platform={st.post.platform} post={st.post.scraped} autoPolish onInsert={onInsert} />
              )}

              {load.s === 'loading' && load.partial.length > 0 && (
                <>
                  {load.partial.map((d, i) => (
                    <article key={i} className="fr-draft fr-draft--live">
                      <div className="fr-angle">{String(i + 1).padStart(2, '0')} · {d.angle}</div>
                      <p className="fr-live">{d.text}{i === load.partial.length - 1 && <span className="fr-caret" />}</p>
                    </article>
                  ))}
                  <p className="fr-hint"><Sparkles size={13} /> Writing…</p>
                </>
              )}
              {load.s === 'loading' && load.partial.length === 0 && (
                <div className="fr-loading">
                  {[0, 1].map((i) => (
                    <div key={i} className="fr-skel" style={{ animationDelay: `${i * 120}ms` }}>
                      <span /><span /><span />
                    </div>
                  ))}
                  <p className="fr-hint"><Sparkles size={13} /> Writing in your voice on your Mac…</p>
                </div>
              )}

              {load.s === 'error' && (
                <div className="fr-error">
                  <p>{load.message}</p>
                  {load.help && <code>{load.help}</code>}
                  <button className="fr-btn" onClick={() => generate(false)}><RotateCcw size={14} /> Try again</button>
                </div>
              )}

              {load.s === 'ready' && load.usedComments < (st.post.scraped?.comments?.length ?? 0) && (
                <button className="fr-stale" onClick={() => generate(true)}>
                  <RotateCcw size={12} /> Drafted before the comments loaded. Regenerate to use them
                </button>
              )}
              {load.s === 'ready' && load.drafts.map((d, i) => (
                <DraftCard
                  key={`${st.post!.id}-${d.angle}-${i}`}
                  i={i}
                  angle={d.angle}
                  text={edited[i] ?? d.text}
                  setText={(t) => setEdited((e) => ({ ...e, [i]: t }))}
                  postId={st.post!.id}
                  platform={st.post!.platform}
                  post={st.post!.scraped}
                  reduce={!!reduce}
                  onInsert={onInsert}
                />
              ))}
              {load.s === 'ready' && !load.complete && (
                <button className="fr-more" onClick={more} disabled={moreBusy}>
                  <Sparkles size={13} />
                  {moreBusy ? 'Writing more…' : `More: ${commentAngles(st.post.platform, st.post.text, 'more', load.tone).map((x) => x.toLowerCase().replace(' with your take', '')).join(', ')}`}
                </button>
              )}
              {load.s === 'ready' && st.ownText == null && (
                <OwnReply key={`own-empty-${st.post.id}`} initial="" postId={st.post.id} platform={st.post.platform} post={st.post.scraped} onInsert={onInsert} />
              )}
            </section>

            <footer className="fr-foot">
              <button className="fr-ghost" onClick={() => generate(true)} disabled={load.s === 'loading'}><RotateCcw size={13} /> Regenerate</button>
              <button className="fr-ghost" onClick={dismiss} title="Show fewer posts like this"><ThumbsDown size={13} /> Not for me</button>
              <a className="fr-ghost" href={st.post.url} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Open</a>
              {load.s === 'ready' && <span className="fr-model">{load.model}</span>}
            </footer>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {!st.panelOpen && st.editor && !st.paused && <EditorBar />}
      <ClickShield />

      <AnimatePresence>
        {st.ownProfile && !st.paused && <ProfilePill />}
        {!st.ownProfile && st.ownPage && !st.paused && <LearnPill count={st.ownPostsOnPage} learn={learnFromPage} />}
        {st.paused && (
          <motion.div className="fr-pill fr-pill--muted" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <Pause size={13} /> Frontrow memory paused
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

function Mark() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden>
      <rect width="24" height="24" rx="6" fill="var(--ink)" />
      <rect x="4" y="6" width="6.5" height="4" rx="1.3" fill="var(--paper)" opacity=".4" />
      <rect x="13.5" y="6" width="6.5" height="4" rx="1.3" fill="var(--paper)" opacity=".4" />
      <rect x="4" y="14" width="6.5" height="4" rx="1.3" fill="var(--paper)" opacity=".9" />
      <rect x="13.5" y="14" width="6.5" height="4" rx="1.3" fill="var(--ember)" />
    </svg>
  );
}

/** One draft: editable text, Copy, rewrite buttons, undo, 👍/👎. */
function DraftCard({ i, angle, text, setText, postId, platform, post, reduce, own = false, onInsert }: {
  i: number; angle: string; text: string; setText: (t: string) => void;
  postId: string; platform: Platform; post?: ScrapedPost; reduce: boolean; own?: boolean; onInsert?: OnInsert;
}) {
  const tool = useDraftTool({ text, setText, angle, postId, platform, post });
  const [copied, setCopied] = useState(false);
  const [ins, setIns] = useState<{ s: 'idle' | 'busy' | 'done' } | { s: 'error'; why: string }>({ s: 'idle' });
  async function insert() {
    if (!onInsert || ins.s === 'busy') return;
    setIns({ s: 'busy' });
    const r = await onInsert(text, angle);
    setIns(r.ok ? { s: 'done' } : { s: 'error', why: r.why || 'Couldn\u2019t insert. Use Copy instead.' });
    if (r.ok) setTimeout(() => setIns({ s: 'idle' }), 2500);
  }
  async function copy() {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
    send({ type: 'event', event: { type: 'copy', postId, platform, text, angle } }).catch(() => {});
  }
  return (
    <motion.article
      className={`fr-draft${tool.busy ? ' fr-draft--busy' : ''}`}
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: i * 0.06, duration: 0.28, ease: [0.2, 0.7, 0.2, 1] }}
    >
      <div className="fr-angle-row">
        <span className="fr-angle">{own ? `Your reply · ${angle}` : `${String(i + 1).padStart(2, '0')} · ${angle}`}</span>
        {!own && (
          <span className="fr-votes">
            <button className={`fr-vote${tool.vote === 'up' ? ' is-on' : ''}`} onClick={() => tool.rate('up')} aria-label="Good draft" aria-pressed={tool.vote === 'up'}><ThumbsUp size={12} /></button>
            <button className={`fr-vote${tool.vote === 'down' ? ' is-on' : ''}`} onClick={() => tool.rate('down')} aria-label="Bad draft" aria-pressed={tool.vote === 'down'}><ThumbsDown size={12} /></button>
          </span>
        )}
      </div>
      <textarea
        className="fr-text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={Math.min(7, Math.max(2, Math.ceil(text.length / 48)))}
        aria-label={`${angle} draft`}
        readOnly={!!tool.busy}
      />
      <div className="fr-tools" role="group" aria-label="Rewrite">
        {REWRITES.map((a) => (
          <button key={a} className={`fr-chip${tool.busy === a ? ' is-busy' : ''}`} onClick={() => tool.rewrite(a)} disabled={!!tool.busy}>
            {tool.busy === a ? 'Rewriting…' : REWRITE_LABEL[a]}
          </button>
        ))}
        {tool.prev != null && !tool.busy && (
          <button className="fr-chip fr-chip--ghost" onClick={tool.undo}><Undo2 size={11} /> Undo</button>
        )}
      </div>
      {tool.error && <p className="fr-err-line">{tool.error}</p>}
      {ins.s === 'error' && <p className="fr-err-line">{ins.why}</p>}
      <div className="fr-row">
        <span className="fr-count">{text.length} chars</span>
        <span className="fr-row-actions">
          <button className={`fr-btn fr-btn--ghost ${copied ? 'is-done' : ''}`} onClick={copy} aria-label="Copy">
            {copied ? <Check size={14} /> : <Copy size={14} />}
          </button>
          {onInsert && (
            <button className={`fr-btn ${ins.s === 'done' ? 'is-done' : ''}`} onClick={insert} disabled={ins.s === 'busy' || !!tool.busy} title="Put it in the comment box. You review it and press Post.">
              {ins.s === 'busy' ? 'Inserting…' : ins.s === 'done' ? <><Check size={14} /> Inserted</> : <><CornerDownLeft size={14} /> Insert</>}
            </button>
          )}
        </span>
      </div>
    </motion.article>
  );
}

/** Your own words: type (or bring from the comment box) and Polish them, keeping your meaning. */
function OwnReply({ initial, postId, platform, post, autoPolish = false, onInsert }: {
  initial: string; postId: string; platform: Platform; post?: ScrapedPost; autoPolish?: boolean; onInsert?: OnInsert;
}) {
  const [text, setText] = useState(initial);
  const [polished, setPolished] = useState<Draft[] | null>(null);
  const [check, setCheck] = useState<FactCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(!!initial);
  const cancel = useRef<AbortController | null>(null);
  useEffect(() => () => cancel.current?.abort(), []);

  async function polish(src = text) {
    if (!src.trim() || busy) return;
    cancel.current = new AbortController();
    setBusy(true);
    setError(null);
    setPolished([]);
    setCheck(null);
    try {
      const r = await stream({ kind: 'rewrite', req: { text: src, action: 'Polish' as RewriteAction, postId, post, platform } }, (p) => setPolished(p), cancel.current.signal);
      setPolished(r.options ?? [{ angle: 'Improved', text: r.text }]);
      setCheck(r.check ?? null);
    } catch (e: any) {
      setPolished(null);
      setError(e.message);
    }
    setBusy(false);
  }

  useEffect(() => {
    if (autoPolish && initial.trim()) polish(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!open) {
    return (
      <button className="fr-own-open" onClick={() => setOpen(true)}>
        <Wand2 size={13} /> Write your own and polish it
      </button>
    );
  }
  return (
    <div className="fr-own">
      <div className="fr-angle">Your own reply</div>
      <textarea
        className="fr-own-input"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); polish(); } }}
        placeholder="Type it roughly. Frontrow fixes grammar and flow, keeps your words."
        rows={3}
        aria-label="Your own reply"
      />
      <div className="fr-row">
        <span className="fr-count">⌘ Enter</span>
        <button className="fr-btn" onClick={() => polish()} disabled={busy || !text.trim()}>
          <Wand2 size={14} /> {busy ? 'Polishing…' : 'Polish'}
        </button>
      </div>
      {error && <p className="fr-err-line">{error}</p>}
      {polished != null && busy && (polished.length
        ? polished.map((o, k) => (
          <article key={k} className="fr-draft fr-draft--live">
            <div className="fr-angle">Your reply · {o.angle}</div>
            <p className="fr-live">{o.text}{k === polished.length - 1 && <span className="fr-caret" />}</p>
          </article>
        ))
        : <p className="fr-hint"><Wand2 size={13} /> {looksFactual(text) ? 'Checking the facts and polishing…' : 'Polishing…'}</p>)}
      {check && !busy && <FactNote check={check} />}
      {polished != null && !busy && polished.map((o, k) => (
        <DraftCard
          key={`${o.angle}-${k}`}
          i={k}
          angle={o.angle}
          own
          text={o.text}
          setText={(t) => setPolished((all) => (all ?? []).map((x, j) => (j === k ? { ...x, text: t } : x)))}
          postId={postId}
          platform={platform}
          post={post}
          reduce
          onInsert={onInsert}
        />
      ))}
    </div>
  );
}

/** The site's own publish buttons: the bar must never sit on these. */
const SUBMIT = '[data-testid="tweetButtonInline"], [data-testid="tweetButton"], button.comments-comment-box__submit-button, button[type="submit"]';

const VERDICT: Record<FactCheck['verdict'], { icon: string; label: string; cls: string }> = {
  supported: { icon: '✓', label: 'Checks out', cls: 'ok' },
  partly: { icon: '!', label: 'Partly right', cls: 'warn' },
  unsupported: { icon: '✕', label: 'Sources disagree', cls: 'bad' },
  unknown: { icon: '?', label: "Couldn't verify", cls: 'unk' },
};

/** What the fact-check found, with links to the sources. */
function FactNote({ check }: { check: FactCheck }) {
  const v = VERDICT[check.verdict];
  const seen = new Set<string>();
  const links = check.sources.filter((s) => !seen.has(s.url) && seen.add(s.url)).slice(0, 3);
  return (
    <div className={`fr-fact fr-fact--${v.cls}`} role="status">
      <div className="fr-fact-head"><span className="fr-fact-icon" aria-hidden>{v.icon}</span>{v.label}</div>
      {check.note && <p className="fr-fact-note">{check.note}</p>}
      {links.length > 0 && (
        <div className="fr-fact-src">
          {links.map((s) => <a key={s.url} href={s.url} target="_blank" rel="noreferrer">{s.title}</a>)}
        </div>
      )}
    </div>
  );
}

/** LinkedIn's submit is a plain button labelled "Comment"/"Post"/"Reply" with no aria-label. */
function textSubmits(): Element[] {
  return [...document.querySelectorAll('button:not([aria-label])')].filter((b) => /^(comment|post|reply)$/i.test((b.textContent || '').trim()));
}

/** A small bar under the comment box you're typing in: replies ready, and Polish. */
function EditorBar() {
  const st = useContentState();
  const ed = st.editor!;
  const ready = st.ready[ed.postId];
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [hasText, setHasText] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    // The reply form = the smallest ancestor that holds the site's own Post/Reply/Comment button.
    // Stops early when the container gets much taller than the box: before you type, LinkedIn has no
    // submit button yet, and climbing further would pull in the post's other buttons (sort, Follow).
    const findScope = () => {
      const boxH = ed.el.getBoundingClientRect().height;
      let scope: Element = ed.el;
      for (let n: Element | null = ed.el.parentElement, i = 0; n && n !== document.body && i < 40; n = n.parentElement, i++) {
        if (n.querySelector(SUBMIT)) return n;
        if (n.getBoundingClientRect().height > boxH + 140) break;
        scope = n;
      }
      return scope;
    };
    let scope = findScope();
    // Re-measure only when something moved: scroll, resize, typing, or the form changing size.
    // (It used to run on every animation frame, which kept the page busy while you typed.)
    let queued = false;
    const place = () => {
      queued = false;
      if (!ed.el.isConnected) { setState({ editor: null }); return; }
      const r = ed.el.getBoundingClientRect();
      const w = barRef.current?.offsetWidth ?? 220;
      // Sit below the whole comment box, including the site's own toolbar and Post/Comment button,
      // so the bar never covers a button you might click to publish.
      let bottom = r.bottom;
      const near = [...document.querySelectorAll(SUBMIT), ...textSubmits()].filter((b) => {
        const br = b.getBoundingClientRect();
        return br.height && br.top >= r.top - 4 && br.top <= r.bottom + 120;
      });
      for (const b of [...scope.querySelectorAll('button, [role="button"]'), ...near]) {
        const br = b.getBoundingClientRect();
        // Any visible control of the form just below the text (X's field is only as wide as the text).
        if (br.height && br.top >= r.top - 4 && br.top <= r.bottom + 90) bottom = Math.max(bottom, br.bottom);
      }
      const top = bottom + 8;
      const left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8));
      const fits = top + 36 < innerHeight && r.bottom > 0;
      setPos((p) => (!fits ? null : p && p.top === top && p.left === left ? p : { top, left }));
      setHasText((ed.el.innerText || (ed.el as HTMLTextAreaElement).value || '').trim().length >= 8);
    };
    const queue = () => { if (!queued) { queued = true; requestAnimationFrame(place); } };
    const onType = () => { scope = findScope(); queue(); }; // the Post button can appear once you type
    place();
    addEventListener('scroll', queue, { capture: true, passive: true });
    addEventListener('resize', queue, { passive: true });
    ed.el.addEventListener('input', onType);
    const ro = new ResizeObserver(queue);
    ro.observe(scope);
    ro.observe(ed.el);
    const safety = setInterval(() => { if (!ed.el.isConnected) setState({ editor: null }); }, 1500);
    return () => {
      removeEventListener('scroll', queue, { capture: true });
      removeEventListener('resize', queue);
      ed.el.removeEventListener('input', onType);
      ro.disconnect();
      clearInterval(safety);
    };
  }, [ed.el]);

  const open = (ownText?: string) => {
    // The bar disappears when the panel opens; catch a quick second click so it can't land on the page below.
    const r = barRef.current?.getBoundingClientRect();
    if (r) window.dispatchEvent(new CustomEvent('frontrow:shield', { detail: { top: r.top - 8, left: r.left - 8, width: r.width + 16, height: r.height + 16 } }));
    window.dispatchEvent(new CustomEvent('frontrow:open', { detail: { postId: ed.postId, ownText } }));
  };
  const own = () => (ed.el.innerText || (ed.el as HTMLTextAreaElement).value || '').trim();
  return (
    <motion.div
      ref={barRef}
      className="fr-edbar"
      style={pos ? { top: pos.top, left: pos.left } : { top: -9999, left: -9999 }}
      aria-hidden={!pos}
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      onMouseDown={(e) => e.preventDefault() /* keep focus in the comment box */}
    >
      <Mark />
      <button className="fr-edbtn" onClick={() => open()}>
        {ready?.state === 'ready' ? <><b>{ready.count}</b> {ready.count === 1 ? 'reply' : 'replies'} ready</> : <><Sparkles size={13} /> Suggest replies</>}
      </button>
      <span className="fr-edsep" />
      <button className="fr-edbtn" onClick={() => open(own())} disabled={!hasText} title={hasText ? 'Fix grammar and flow, keep your words' : 'Type your reply first'}>
        <Wand2 size={13} /> Polish mine
      </button>
    </motion.div>
  );
}

/** Sun/moon in the panel header. Flips what you see now, and remembers it everywhere. */
function PanelThemeToggle() {
  const st = useContentState();
  const dark = frontrowIsDark(st.theme);
  const next = dark ? 'light' : 'dark';
  return (
    <button
      className="fr-icon"
      onClick={() => { setState({ theme: next }); send({ type: 'theme:set', theme: next }).catch(() => {}); }}
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
    >
      {dark ? <Sun size={15} /> : <Moon size={15} />}
    </button>
  );
}

/** Invisible, short-lived blocker over where the bar was. */
function ClickShield() {
  const [rect, setRect] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  useEffect(() => {
    let timer = 0;
    const on = (e: Event) => {
      setRect((e as CustomEvent).detail);
      clearTimeout(timer);
      timer = window.setTimeout(() => setRect(null), 800);
    };
    window.addEventListener('frontrow:shield', on);
    return () => { window.removeEventListener('frontrow:shield', on); clearTimeout(timer); };
  }, []);
  if (!rect) return null;
  return <div aria-hidden style={{ position: 'fixed', zIndex: 2147483002, ...rect }} onClick={(e) => e.stopPropagation()} />;
}

/** On your own profile: learn your niche, audience, tone and voice from it, in one click. */
function ProfilePill() {
  const st = useContentState();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const label: Record<string, string> = {
    name: 'name', niche: 'niche', audience: 'audience', goals: 'goals', tone: 'tone', linkedinUrl: 'LinkedIn link', xHandle: 'X handle',
    'brand.positioning': 'positioning', 'brand.story': 'your story', 'brand.pillars': 'pillars', 'brand.connections': 'who to connect with',
  };
  return (
    <motion.button
      className="fr-pill"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 12 }}
      disabled={busy}
      onClick={async () => {
        const p = getState().ownProfile;
        if (!p || busy) return;
        setBusy(true);
        setMsg('Reading your profile\u2026');
        try {
          const r = await send({ type: 'profile:import', profile: p });
          const parts = [
            r.added ? `saved ${r.added} post${r.added === 1 ? '' : 's'} for your voice` : '',
            r.filled.length ? `filled ${r.filled.map((k) => label[k] || k.replace(/^brand\./, '')).join(', ')}` : '',
            r.suggested.length ? `${r.suggested.length} suggestion${r.suggested.length === 1 ? '' : 's'} in Settings` : '',
          ].filter(Boolean);
          setMsg(parts.length ? `Done: ${parts.join(' \u00b7 ')}` : 'Nothing new to learn here');
        } catch (e: any) {
          setMsg(e.message);
        }
        setBusy(false);
        setTimeout(() => setMsg(null), 5000);
      }}
    >
      <BookOpenText size={14} />
      {msg ?? <>Set up Frontrow from my profile{st.ownProfile?.posts.length ? <span className="fr-pill-n">{st.ownProfile.posts.length}</span> : null}</>}
    </motion.button>
  );
}

function LearnPill({ count, learn }: { count: number; learn: () => Promise<{ added: number }> }) {
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <motion.button
      className="fr-pill"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 12 }}
      onClick={async () => {
        try {
          const { added } = await learn();
          setMsg(added ? `Learned from ${added} new post${added === 1 ? '' : 's'}` : 'Nothing new here — scroll for more');
        } catch (e: any) {
          setMsg(e.message);
        }
        setTimeout(() => setMsg(null), 2600);
      }}
    >
      <BookOpenText size={14} />
      {msg ?? <>Learn my voice from this page <span className="fr-pill-n">{count}</span></>}
    </motion.button>
  );
}
