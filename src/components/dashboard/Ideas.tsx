import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { motion } from 'motion/react';
import { ChevronDown, CornerUpRight, RotateCcw, CheckCheck } from 'lucide-react';
import { db } from '@/lib/db';
import { todayKey } from '@/lib/engine';
import { send } from '@/lib/messages';
import { addVoiceSamples } from '@/lib/memory';
import type { AIStatus } from '@/lib/ai';
import type { PostIdea } from '@/lib/types';
import { Button, Chip, CopyButton, PlatformMark, Skeleton, cx, useToast } from './ui';
import { useAction } from './hooks';

function composerUrl(idea: PostIdea, text: string) {
  return idea.platform === 'x'
    ? `https://x.com/intent/post?text=${encodeURIComponent(text.split('\n\n---\n\n')[0].slice(0, 280))}`
    : 'https://www.linkedin.com/feed/?shareActive=true';
}

export function Ideas({ status, platform }: { status: AIStatus | null; platform?: 'linkedin' | 'x' }) {
  const row = useLiveQuery(() => db.suggestions.get(`ideas:${todayKey()}`), [], null);
  // Through the background worker, so it shares the one-request-at-a-time queue with your comments.
  const gen = useAction((regenerate: boolean, auto: boolean = false) => send({ type: 'ideas:generate', regenerate, auto }));
  // No automatic run here: on a 16 GB Mac the big model takes minutes, so today's ideas are written in
  // the background while you're away from LinkedIn/X. "Write now" is there if you want them sooner.

  const all = row?.ideas;
  const ideas = all && platform ? all.filter((i) => i.platform === platform) : all;
  return (
    <div>
      {gen.busy && !ideas && (
        <ol className="grid gap-8">
          {[0, 1, 2].map((i) => (
            <li key={i} className="grid grid-cols-[40px_1fr] gap-4">
              <div className="font-mono text-[13px] leading-none text-ink-3">{String(i + 1).padStart(2, '0')}</div>
              <div className="grid gap-4 pt-2"><div className="skeleton h-6 w-3/4" /><Skeleton lines={3} /></div>
            </li>
          ))}
          <p className="kicker">Writing in your voice on this Mac with your best model. This takes a few minutes; comments you ask for go first.</p>
        </ol>
      )}

      {gen.error && (
        <div className="rounded-2xl border border-err/40 bg-err-soft/40 p-5 text-[13.5px]">
          <div className="font-medium text-err">{gen.error.message}</div>
          {gen.error.help && <div className="mt-1 font-mono text-[12px] text-ink-2">{gen.error.help}</div>}
        </div>
      )}

      {!ideas && !gen.busy && !gen.error && (
        <div className="rounded-2xl border border-dashed border-rule p-8 text-center">
          <p className="font-display text-[18px] leading-tight">Today's ideas aren't written yet.</p>
          <p className="mx-auto mt-2 max-w-md text-[13.5px] text-ink-2">
            Frontrow writes them with your best model while you're away from LinkedIn and X (it takes a few minutes),
            so they're ready when you come back. They're built from your niche, what you lingered on, and what's trending.
          </p>
          <Button variant="ember" className="mt-5" onClick={() => gen.run(false)} disabled={!status?.ok}>Write now (a few minutes)</Button>
        </div>
      )}

      {all && ideas && ideas.length === 0 && (
        <p className="rounded-2xl border border-dashed border-rule p-6 text-[13.5px] text-ink-2">No {platform === 'x' ? 'X' : 'LinkedIn'} ideas in today's batch. Write a new batch below.</p>
      )}
      {all && ideas && (
        <>
          <ol className="grid">
            {ideas.map((idea, i) => <IdeaItem key={`${row!.createdAt}-${i}`} idea={idea} i={i} />)}
          </ol>
          <div className="mt-4 flex items-center gap-3">
            <Button variant="ghost" busy={gen.busy} onClick={() => gen.run(true)} disabled={!status?.ok}>
              {!gen.busy && <RotateCcw size={14} />} New ideas
            </Button>
            <span className="font-mono text-[11px] text-ink-3">{row!.model}</span>
          </div>
        </>
      )}
    </div>
  );
}

function IdeaItem({ idea, i }: { idea: PostIdea; i: number }) {
  const [open, setOpen] = useState(i === 0);
  const [text, setText] = useState(idea.body);
  const toast = useToast();
  return (
    <motion.li
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: i * 0.07, duration: 0.35, ease: [0.2, 0.7, 0.2, 1] }}
      className="grid grid-cols-[28px_1fr] gap-4 border-b border-rule py-6 first:pt-0 last:border-b-0 sm:grid-cols-[40px_1fr]"
    >
      <div className="pt-1 font-mono text-[13px] leading-none text-ink-3 tabular">{String(i + 1).padStart(2, '0')}</div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <PlatformMark platform={idea.platform} />
          {idea.format && <Chip>{idea.format}</Chip>}
          {idea.topic && <Chip tone="ember">{idea.topic}</Chip>}
          {idea.pillar && <Chip tone="moss">builds: {idea.pillar}</Chip>}
        </div>
        <h3 className="mt-3 max-w-[48ch] font-display text-[19px] leading-[1.3] text-balance">
          {idea.hook || idea.body.split('\n')[0]}
        </h3>
        {idea.whyNow && (
          <p className="mt-3 max-w-[62ch] text-[13.5px] leading-relaxed text-ink-2">
            <span className="kicker mr-2 text-ember">Why now</span>{idea.whyNow}
          </p>
        )}

        <button
          onClick={() => setOpen(!open)}
          className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-medium text-ink-2 hover:text-ink"
          aria-expanded={open}
        >
          <ChevronDown size={15} className={cx('transition-transform duration-200', open && 'rotate-180')} />
          {open ? 'Hide draft' : 'Read the draft'}
        </button>

        {open && (
          <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="mt-3 max-w-[68ch]">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={Math.min(16, Math.max(5, text.split('\n').length + 2))}
              className="w-full resize-y rounded-2xl border border-rule bg-surface p-5 text-[14.5px] leading-[1.65] text-ink focus:border-ink-3 focus:outline-none"
              aria-label="Post draft"
            />
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <CopyButton text={text} />
              <a
                href={composerUrl(idea, text)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-9 items-center gap-2 rounded-[10px] border border-rule bg-surface px-3.5 text-[13px] font-medium transition-colors hover:border-ink-3"
              >
                <CornerUpRight size={14} /> Open {idea.platform === 'x' ? 'X' : 'LinkedIn'} composer
              </a>
              <Button
                variant="ghost"
                onClick={async () => {
                  await addVoiceSamples([{ platform: idea.platform, kind: 'post', text, posted: true }]);
                  toast('Saved — Frontrow will learn from this post');
                }}
              >
                <CheckCheck size={14} /> I posted this
              </Button>
            </div>
          </motion.div>
        )}
      </div>
    </motion.li>
  );
}
