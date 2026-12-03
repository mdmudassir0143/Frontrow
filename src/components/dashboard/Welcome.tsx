import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import type { AIStatus } from '@/lib/ai';
import type { Settings } from '@/lib/types';
import { Button, Code, Field, inputCls, cx } from './ui';
import { Mark } from '@/components/Logo';

const STEPS = ['You', 'Your niche', 'Your voice', 'Local AI'] as const;

export function Welcome({ settings, save, status, refreshStatus, onDone }: {
  settings: Settings; save: (p: Partial<Settings>) => Promise<Settings>; status: AIStatus | null; refreshStatus: () => void; onDone: () => void;
}) {
  const [step, setStep] = useState(0);
  const [d, setD] = useState(settings);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setD((x) => ({ ...x, [k]: v }));

  async function finish() {
    await save({ ...d, onboarded: true });
    onDone();
  }

  return (
    <div className="relative z-10 grid min-h-screen lg:grid-cols-[minmax(380px,0.9fr)_1.1fr]">
      {/* Left: editorial cover */}
      <aside className="relative flex flex-col justify-between overflow-hidden border-b border-rule bg-ink px-8 py-10 text-paper lg:border-r lg:border-b-0 lg:px-14 lg:py-14">
        <Cover />
        <div className="relative">
          <span className="inline-flex items-center gap-2.5"><Mark size={26} /><span className="font-display text-[18px]">Frontrow</span></span>
        </div>
        <div className="relative mt-16 lg:mt-0">
          <p className="font-display text-[34px] leading-[1.1] tracking-[-0.03em] lg:text-[46px]">
            Be early to the <span className="text-[#ff8a5c]">right</span> conversations.
          </p>
          <p className="mt-6 max-w-[42ch] text-[15px] leading-relaxed text-paper/70">
            A private desk that learns from how you scroll, then suggests what to post and where to comment — in your voice.
            It never posts for you, and nothing leaves this Mac.
          </p>
        </div>
        <ol className="relative mt-12 flex w-fit gap-6 rounded-full bg-ink/80 py-1 pr-3 backdrop-blur-sm lg:mt-0">
          {STEPS.map((s, i) => (
            <li key={s} className={cx('font-mono text-[11px] uppercase tracking-[0.08em] transition-colors', i === step ? 'text-paper' : i < step ? 'text-paper/60' : 'text-paper/30')}>
              <span className="mr-1.5">{String(i + 1).padStart(2, '0')}</span>{s}
            </li>
          ))}
        </ol>
      </aside>

      {/* Right: the form */}
      <main className="flex items-center px-6 py-12 sm:px-12 lg:px-20">
        <div className="w-full max-w-[560px]">
          <AnimatePresence mode="wait">
            <motion.div
              key={step}
              initial={{ opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -12 }}
              transition={{ duration: 0.28, ease: [0.2, 0.7, 0.2, 1] }}
              className="grid gap-6"
            >
              <div>
                <div className="kicker">Step {step + 1} of {STEPS.length}</div>
                <h1 className="mt-3 font-display text-[28px] leading-tight">
                  {['Who are you?', 'What do you talk about?', 'How do you sound?', 'Your local AI'][step]}
                </h1>
              </div>

              {step === 0 && (
                <>
                  <Field label="Your name"><input autoFocus className={inputCls} value={d.name} onChange={(e) => set('name', e.target.value)} /></Field>
                  <Field label="LinkedIn profile URL" hint="Lets Frontrow recognise your own posts and learn your voice from them.">
                    <input className={inputCls} value={d.linkedinUrl} onChange={(e) => set('linkedinUrl', e.target.value)} placeholder="https://www.linkedin.com/in/you" />
                  </Field>
                  <Field label="X handle"><input className={inputCls} value={d.xHandle} onChange={(e) => set('xHandle', e.target.value)} placeholder="@you" /></Field>
                </>
              )}

              {step === 1 && (
                <>
                  <Field label="Your niche / topics" hint="Comma separated — the more specific, the better the picks.">
                    <textarea autoFocus className={cx(inputCls, 'min-h-[90px]')} value={d.niche} onChange={(e) => set('niche', e.target.value)} placeholder="AI agents, SaaS growth, React, remote work" />
                  </Field>
                  <Field label="Who do you want to reach?"><input className={inputCls} value={d.audience} onChange={(e) => set('audience', e.target.value)} placeholder="Startup founders, tech recruiters" /></Field>
                  <Field label="What's the goal?"><input className={inputCls} value={d.goals} onChange={(e) => set('goals', e.target.value)} placeholder="Land a senior role / get clients / build authority" /></Field>
                </>
              )}

              {step === 2 && (
                <>
                  <Field label="Tone"><input autoFocus className={inputCls} value={d.tone} onChange={(e) => set('tone', e.target.value)} /></Field>
                  <Field label="Languages you post in"><input className={inputCls} value={d.languages} onChange={(e) => set('languages', e.target.value)} /></Field>
                  <Field label="Never talk about"><input className={inputCls} value={d.avoid} onChange={(e) => set('avoid', e.target.value)} placeholder="Politics, religion" /></Field>
                  <p className="text-[13px] leading-relaxed text-ink-3">
                    Frontrow learns the rest by itself — from your own posts, the comments you write, and how you edit its drafts.
                  </p>
                </>
              )}

              {step === 3 && (
                <div className="grid gap-4">
                  <StatusLine ok={!!status?.ok} label={status?.ok ? 'Ollama is running' : status?.error || 'Checking Ollama…'} />
                  {status?.ok && <StatusLine ok label={`Writing with ${status.chatModel}`} />}
                  {status?.ok && <StatusLine ok={!!status.embedModel} label={status.embedModel ? `Memory search with ${status.embedModel}` : 'No embedding model — using keyword matching'} />}
                  {status?.ok && status.preferredInstalled === false && (
                    <div className="rounded-2xl border border-rule bg-surface p-5 text-[13.5px] leading-relaxed text-ink-2">
                      <div className="mb-1 font-medium text-ink">Recommended later (needs Wi-Fi, ~6.6 GB)</div>
                      <Code>ollama pull {status.preferredModel}</Code>
                      <p className="mt-2">You can start now — Frontrow switches to it automatically once it's installed.</p>
                    </div>
                  )}
                  {!status?.ok && status?.help && <p className="text-[13.5px] text-ink-2">Fix: <Code>{status.help}</Code></p>}
                  <div><Button variant="ghost" onClick={refreshStatus}>Check again</Button></div>
                </div>
              )}
            </motion.div>
          </AnimatePresence>

          <div className="mt-10 flex items-center justify-between">
            <Button variant="ghost" onClick={() => setStep((s) => s - 1)} disabled={step === 0}><ArrowLeft size={14} /> Back</Button>
            {step < STEPS.length - 1 ? (
              <Button variant="primary" onClick={() => setStep((s) => s + 1)}>Continue <ArrowRight size={14} /></Button>
            ) : (
              <Button variant="ember" onClick={finish}>Open my desk <ArrowRight size={14} /></Button>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

function StatusLine({ ok, label }: { ok: boolean; label: string }) {
  return (
    <div className="flex items-center gap-3 text-[14px]">
      <span className={cx('inline-grid size-5 place-items-center rounded-full', ok ? 'bg-moss text-paper' : 'bg-err-soft text-err')}>
        {ok ? <Check size={12} strokeWidth={3} /> : <span className="text-[11px] font-bold">!</span>}
      </span>
      {label}
    </div>
  );
}

/** Abstract "front row" motif: rows of seats, a few lit in ember — drawn, not stock. */
function Cover() {
  const rows = 9, cols = 14;
  const lit = new Set(['5-3', '5-4', '6-9', '4-11', '7-6', '5-12', '4-1']);
  return (
    <svg
      className="pointer-events-none absolute -right-24 -bottom-16 hidden w-[640px] opacity-90 lg:block"
      style={{ maskImage: 'linear-gradient(to bottom, transparent 0%, transparent 42%, black 78%)', WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, transparent 42%, black 78%)' }}
      viewBox="0 0 640 420"
      aria-hidden
    >
      {Array.from({ length: rows }).map((_, r) =>
        Array.from({ length: cols }).map((__, c) => {
          const x = 30 + c * 44 + (r % 2) * 22;
          const y = 30 + r * 44;
          const on = lit.has(`${r}-${c}`);
          return (
            <motion.rect
              key={`${r}-${c}`}
              x={x} y={y} width={26} height={18} rx={6}
              fill={on ? '#ff7a45' : 'none'}
              stroke={on ? '#ff7a45' : 'rgba(236,237,239,.16)'}
              strokeWidth={1.2}
              initial={{ opacity: 0 }}
              animate={{ opacity: on ? 1 : 0.35 + r * 0.07 }}
              transition={{ delay: 0.02 * (r * cols + c) * 0.25 + (on ? 0.6 : 0), duration: 0.5 }}
            />
          );
        }),
      )}
    </svg>
  );
}
