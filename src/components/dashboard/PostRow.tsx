import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, PenLine, RotateCcw, X as XIcon } from 'lucide-react';
import { stream } from '@/lib/messages';
import { recordEvent } from '@/lib/memory';
import { db } from '@/lib/db';
import type { Draft, Settings, StoredPost } from '@/lib/types';
import { Button, Chip, CopyButton, PlatformMark, Skeleton, cx } from './ui';
import { DraftActions } from '@/components/DraftActions';
import { timeAgo, useAction } from './hooks';

export function PostRow({ post, settings, index = 0 }: { post: StoredPost; settings: Settings; index?: number }) {
  const [open, setOpen] = useState(false);
  const [drafts, setDrafts] = useState<{ drafts: Draft[]; model: string; complete?: boolean } | null>(null);
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [partial, setPartial] = useState<Draft[]>([]);
  const gen = useAction(async (regenerate: boolean) => {
    if (regenerate) recordEvent({ type: 'regenerate', postId: post.id, platform: post.platform }, settings);
    setPartial([]);
    const r = await stream({ kind: 'comment', postId: post.id, regenerate }, setPartial);
    setDrafts(r);
    setEdits({});
  });
  const more = useAction(async () => {
    const r = await stream({ kind: 'comment', postId: post.id, mode: 'more' }, (partial) => setDrafts((d) => (d ? { ...d, drafts: partial } : d)));
    setDrafts(r);
  });
  const hot = post.score >= settings.hotThreshold;

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && !drafts && !gen.busy) gen.run(false);
  }

  return (
    <motion.li
      layout="position"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0, marginTop: 0 }}
      transition={{ delay: Math.min(index, 8) * 0.035, duration: 0.3, ease: [0.2, 0.7, 0.2, 1] }}
      className="group border-b border-rule last:border-b-0"
    >
      <div className="grid grid-cols-[52px_1fr] gap-4 py-5 sm:grid-cols-[64px_1fr_auto] sm:gap-6">
        <div className="pt-0.5">
          <div className={cx('font-mono text-[26px] leading-none tabular tracking-[-0.03em]', hot ? 'text-ember' : 'text-ink-2')}>{post.score}</div>
          <div className="mt-2 h-[3px] w-full overflow-hidden rounded-full bg-rule">
            <div className={cx('h-full rounded-full', hot ? 'bg-ember' : 'bg-ink-3')} style={{ width: `${post.score}%` }} />
          </div>
        </div>

        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <PlatformMark platform={post.platform} />
            <span className="font-medium">{post.author || 'Unknown'}</span>
            {post.authorHeadline && <span className="hidden max-w-[320px] truncate text-[12.5px] text-ink-3 md:inline">{post.authorHeadline}</span>}
            <span className="font-mono text-[11.5px] text-ink-3">· {timeAgo(post.postedAt ?? post.firstSeen)}</span>
            {post.commented && <Chip tone="moss">You commented</Chip>}
          </div>
          <p className="mt-2 line-clamp-2 max-w-[70ch] text-[14.5px] leading-relaxed text-ink-2">{post.text}</p>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {post.reasons.slice(0, 4).map((r) => <Chip key={r} tone={hot ? 'ember' : 'neutral'}>{r}</Chip>)}
            <span className="ml-1 font-mono text-[11px] text-ink-3">
              {post.metrics.likes} likes · {post.metrics.comments} comments
            </span>
          </div>
        </div>

        <div className="col-span-2 flex items-start gap-1.5 sm:col-span-1">
          <Button variant={open ? 'primary' : 'quiet'} onClick={toggle}>
            <PenLine size={14} /> {open ? 'Hide' : 'Draft'}
          </Button>
          <a
            href={post.url}
            target="_blank"
            rel="noreferrer"
            onClick={() => recordEvent({ type: 'open', postId: post.id, platform: post.platform }, settings)}
            className="inline-grid size-9 place-items-center rounded-[10px] text-ink-2 transition-colors hover:bg-sunk hover:text-ink"
            aria-label="Open post"
            title="Open post"
          >
            <ArrowUpRight size={16} />
          </a>
          <button
            onClick={async () => { await recordEvent({ type: 'dismiss', postId: post.id, platform: post.platform }, settings); await db.posts.update(post.id, { dismissed: true }); }}
            className="inline-grid size-9 place-items-center rounded-[10px] text-ink-3 opacity-60 transition hover:bg-sunk hover:text-ink hover:opacity-100"
            aria-label="Not for me"
            title="Not for me — show fewer like this"
          >
            <XIcon size={15} />
          </button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease: [0.2, 0.7, 0.2, 1] }}
            className="overflow-hidden"
          >
            <div className="pb-6 sm:pl-[88px]">
              {gen.busy && partial.length === 0 && (
                <div className="grid gap-3 md:grid-cols-3">
                  {[0, 1, 2].map((i) => <div key={i} className="rounded-2xl border border-rule bg-surface p-4"><Skeleton lines={4} /></div>)}
                </div>
              )}
              {gen.busy && partial.length > 0 && (
                <div className="grid gap-3 md:grid-cols-3" aria-live="polite">
                  {partial.map((d, i) => (
                    <div key={i} className="rounded-2xl border border-dashed border-rule bg-surface p-4">
                      <div className="kicker mb-3">{String(i + 1).padStart(2, '0')} · {d.angle}</div>
                      <p className="text-[14px] leading-relaxed whitespace-pre-wrap">{d.text}{i === partial.length - 1 && <span className="caret" />}</p>
                    </div>
                  ))}
                </div>
              )}
              {gen.error && (
                <div className="rounded-2xl border border-err/40 bg-err-soft/40 p-4 text-[13.5px]">
                  <div className="font-medium text-err">{gen.error.message}</div>
                  {gen.error.help && <div className="mt-1 font-mono text-[12px] text-ink-2">{gen.error.help}</div>}
                  <Button className="mt-3" onClick={() => gen.run(false)}><RotateCcw size={14} /> Try again</Button>
                </div>
              )}
              {drafts && !gen.busy && (
                <>
                  <div className="grid gap-3 md:grid-cols-3">
                    {drafts.drafts.map((d, i) => {
                      const text = edits[i] ?? d.text;
                      return (
                        <motion.div
                          key={`${d.angle}${i}`}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: i * 0.06 }}
                          className="flex flex-col rounded-2xl border border-rule bg-surface p-4 transition-colors hover:border-ink-3/50"
                        >
                          <div className="kicker mb-3">{String(i + 1).padStart(2, '0')} · {d.angle}</div>
                          <textarea
                            value={text}
                            onChange={(e) => setEdits({ ...edits, [i]: e.target.value })}
                            rows={4}
                            className="w-full flex-1 resize-none bg-transparent text-[14px] leading-relaxed text-ink focus:outline-none"
                            aria-label={`${d.angle} draft`}
                          />
                          <div className="mt-2">
                            <DraftActions compact text={text} setText={(t) => setEdits((e) => ({ ...e, [i]: t }))} angle={d.angle} postId={post.id} platform={post.platform} />
                          </div>
                          <div className="mt-3 flex items-center justify-between">
                            <span className={cx('font-mono text-[11px]', post.platform === 'x' && text.length > 280 ? 'text-err' : 'text-ink-3')}>
                              {text.length}{post.platform === 'x' ? '/280' : ''}
                            </span>
                            <CopyButton
                              text={text}
                              onCopied={() => recordEvent({ type: 'copy', postId: post.id, platform: post.platform, text }, settings)}
                            />
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                  <div className="mt-3 flex items-center gap-3">
                    {!drafts.complete && (
                      <Button onClick={() => more.run()} busy={more.busy}>More angles</Button>
                    )}
                    <Button variant="ghost" onClick={() => gen.run(true)}><RotateCcw size={14} /> Regenerate</Button>
                    <span className="font-mono text-[11px] text-ink-3">{drafts.model} · written on this Mac</span>
                  </div>
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.li>
  );
}
