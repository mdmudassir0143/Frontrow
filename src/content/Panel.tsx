import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { X, Copy, Check, RotateCcw, ExternalLink, Sparkles, ThumbsDown, BookOpenText, Pause } from 'lucide-react';
import { send, stream } from '@/lib/messages';
import { commentAngles } from '@/lib/prompts';
import type { Draft } from '@/lib/types';
import { setState, useContentState } from './store';

type Load =
  | { s: 'idle' }
  | { s: 'loading'; partial: Draft[] }
  | { s: 'ready'; drafts: Draft[]; model: string; usedComments: number; complete: boolean }
  | { s: 'error'; message: string; help?: string };

export function Panel({ learnFromPage }: { learnFromPage: () => Promise<{ added: number }> }) {
  const st = useContentState();
  const reduce = useReducedMotion();
  const [load, setLoad] = useState<Load>({ s: 'idle' });
  const [copied, setCopied] = useState<number | null>(null);
  const [edited, setEdited] = useState<Record<number, string>>({});
  const reqId = useRef(0);

  async function generate(regenerate = false) {
    if (!st.post) return;
    const id = ++reqId.current;
    setLoad({ s: 'loading', partial: [] });
    setEdited({});
    if (regenerate) send({ type: 'event', event: { type: 'regenerate', postId: st.post.id, platform: st.post.platform } }).catch(() => {});
    try {
      const r = await stream({ kind: 'comment', postId: st.post.id, regenerate, post: st.post.scraped }, (partial) => {
        if (id === reqId.current) setLoad({ s: 'loading', partial });
      });
      if (id === reqId.current) setLoad({ s: 'ready', drafts: r.drafts, model: r.model, usedComments: r.usedComments ?? 0, complete: !!r.complete });
    } catch (e: any) {
      if (id === reqId.current) setLoad({ s: 'error', message: e.message, help: e.help });
    }
  }

  const [moreBusy, setMoreBusy] = useState(false);
  /** Write the remaining angles (question, short, repost...) on top of the quick pair. */
  async function more() {
    if (!st.post || load.s !== 'ready') return;
    const id = reqId.current;
    setMoreBusy(true);
    try {
      const r = await stream({ kind: 'comment', postId: st.post.id, mode: 'more', post: st.post.scraped }, (partial) => {
        if (id === reqId.current) setLoad((l) => (l.s === 'ready' ? { ...l, drafts: partial } : l));
      });
      if (id === reqId.current) setLoad({ s: 'ready', drafts: r.drafts, model: r.model, usedComments: r.usedComments ?? 0, complete: true });
    } catch (e: any) {
      if (id === reqId.current) setLoad({ s: 'error', message: e.message, help: e.help });
    }
    setMoreBusy(false);
  }

  useEffect(() => {
    if (st.panelOpen && st.post) generate(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.panelOpen, st.post?.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setState({ panelOpen: false }); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  async function copy(i: number, text: string) {
    await navigator.clipboard.writeText(text);
    setCopied(i);
    setTimeout(() => setCopied((c) => (c === i ? null : c)), 1600);
    send({ type: 'event', event: { type: 'copy', postId: st.post?.id, platform: st.post?.platform, text } }).catch(() => {});
  }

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
            className="fr-panel"
            role="dialog"
            aria-label="Comment suggestions"
            {...slide}
            transition={{ type: 'spring', stiffness: 420, damping: 36 }}
          >
            <header className="fr-head">
              <span className="fr-mark">
                <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden>
                  <rect width="24" height="24" rx="6" fill="var(--ink)" />
                  <rect x="4" y="6" width="6.5" height="4" rx="1.3" fill="var(--paper)" opacity=".4" />
                  <rect x="13.5" y="6" width="6.5" height="4" rx="1.3" fill="var(--paper)" opacity=".4" />
                  <rect x="4" y="14" width="6.5" height="4" rx="1.3" fill="var(--paper)" opacity=".9" />
                  <rect x="13.5" y="14" width="6.5" height="4" rx="1.3" fill="var(--ember)" />
                </svg>
                Frontrow
              </span>
              <span className="fr-sep" />
              <span className="fr-score"><b>{st.post.score}</b>/100</span>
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
                  {[0, 1, 2].map((i) => (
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
                <motion.article
                  key={`${d.angle}-${i}`}
                  className="fr-draft"
                  initial={reduce ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.06, duration: 0.28, ease: [0.2, 0.7, 0.2, 1] }}
                >
                  <div className="fr-angle">{String(i + 1).padStart(2, '0')} · {d.angle}</div>
                  <textarea
                    className="fr-text"
                    value={edited[i] ?? d.text}
                    onChange={(e) => setEdited({ ...edited, [i]: e.target.value })}
                    rows={Math.min(7, Math.max(3, Math.ceil((edited[i] ?? d.text).length / 48)))}
                    aria-label={`${d.angle} draft`}
                  />
                  <div className="fr-row">
                    <span className="fr-count">{(edited[i] ?? d.text).length} chars</span>
                    <button className={`fr-btn ${copied === i ? 'is-done' : ''}`} onClick={() => copy(i, edited[i] ?? d.text)}>
                      {copied === i ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy</>}
                    </button>
                  </div>
                </motion.article>
              ))}
              {load.s === 'ready' && !load.complete && (
                <button className="fr-more" onClick={more} disabled={moreBusy}>
                  {moreBusy ? <><Sparkles size={13} /> Writing more…</> : <><Sparkles size={13} /> More: {commentAngles(st.post.platform, st.post.text, 'more').map((x) => x.toLowerCase().replace(' with your take', '')).join(', ')}</>}
                </button>
              )}
            </section>

            <footer className="fr-foot">
              <button className="fr-ghost" onClick={() => generate(true)} disabled={load.s === 'loading'}><RotateCcw size={13} /> Regenerate</button>
              <button className="fr-ghost" onClick={dismiss} title="Show fewer posts like this"><ThumbsDown size={13} /> Not for me</button>
              <a className="fr-ghost" href={st.post.url} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Open</a>
              {load.s === 'ready' && <span className="fr-model">{load.model}</span>}
            </footer>
          </motion.aside>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {st.ownPage && !st.paused && <LearnPill count={st.ownPostsOnPage} learn={learnFromPage} />}
        {st.paused && (
          <motion.div className="fr-pill fr-pill--muted" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <Pause size={13} /> Frontrow memory paused
          </motion.div>
        )}
      </AnimatePresence>
    </>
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
