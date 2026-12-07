import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { CheckCheck, CornerUpRight, History, PenLine, RotateCcw } from 'lucide-react';
import { send, stream } from '@/lib/messages';
import { kvGet } from '@/lib/db';
import { POST_LENGTHS, postStyles } from '@/lib/prompts';
import type { CustomPostResult } from '@/lib/engine';
import type { Draft, Platform } from '@/lib/types';
import { Button, CopyButton, cx } from '@/components/dashboard/ui';

const field = 'w-full rounded-[10px] border border-rule bg-surface px-3 py-2 text-ink placeholder:text-ink-3 transition-colors focus:border-ink-3 focus:outline-none';

function composeUrl(platform: Platform, text: string) {
  return platform === 'x'
    ? `https://x.com/intent/post?text=${encodeURIComponent(text.split(/\n\s*\n\s*2\//)[0].slice(0, 280))}`
    : 'https://www.linkedin.com/feed/?shareActive=true';
}

/** "Write a post about…": the user's own topic and details, three versions in their voice. */
export function Composer({ platform, compact = false, aiOk = true }: { platform: Platform; compact?: boolean; aiOk?: boolean }) {
  const [topic, setTopic] = useState('');
  const [details, setDetails] = useState('');
  const [chosenStyle, setStyle] = useState<string>('Auto');
  // X and LinkedIn have different style pills; a style from the other platform falls back to Auto.
  const styles = postStyles(platform);
  const style = styles.includes(chosenStyle) ? chosenStyle : 'Auto';
  const [length, setLength] = useState<string>('Medium');
  const [open, setOpen] = useState(!compact);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CustomPostResult | null>(null);
  const [history, setHistory] = useState<CustomPostResult[]>([]);
  const [partial, setPartial] = useState<Draft[]>([]);
  const topicRef = useRef<HTMLInputElement>(null);

  useEffect(() => { kvGet<CustomPostResult[]>('customPosts', []).then(setHistory); }, [result]);
  useEffect(() => { setResult((r) => (r && r.platform !== platform ? null : r)); }, [platform]);

  // Either box is enough: with only details, the details become the topic.
  const canWrite = !!(topic.trim() || details.trim());
  async function write() {
    if (!canWrite || busy) return;
    const t = topic.trim() || details.trim().split(/(?<=[.!?\n])\s/)[0].slice(0, 120);
    const d = topic.trim() ? details : details.trim().length > t.length ? details : '';
    setBusy(true);
    setError(null);
    setPartial([]);
    try {
      setResult(await stream({ kind: 'custom', req: { platform, topic: t, details: d, style, length } }, setPartial));
    } catch (e: any) {
      setError(e.message);
    }
    setBusy(false);
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); write(); }
  };
  const name = platform === 'x' ? 'X' : 'LinkedIn';
  const text = compact ? 'text-[12.5px]' : 'text-[14px]';
  const recent = history.filter((h) => h.platform === platform && h.id !== result?.id).slice(0, compact ? 3 : 5);

  return (
    <div className="grid gap-4">
      <div className={cx('rounded-2xl border border-rule bg-surface', compact ? 'p-3' : 'p-5')}>
        <div className="flex items-center gap-2">
          <PenLine size={compact ? 14 : 16} className="shrink-0 text-ink-3" />
          <input
            ref={topicRef}
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            onFocus={() => setOpen(true)}
            onKeyDown={(e) => { onKey(e); if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); write(); } }}
            placeholder={`Write a ${name} post about…`}
            aria-label="Topic"
            className={cx('min-w-0 flex-1 bg-transparent font-medium text-ink placeholder:font-normal placeholder:text-ink-3 focus:outline-none', compact ? 'text-[13px]' : 'text-[16px]')}
          />
        </div>

        <AnimatePresence initial={false}>
          {open && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
              <textarea
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                onKeyDown={onKey}
                rows={compact ? 3 : 4}
                placeholder="Details (optional): what happened, numbers, names, your opinion, a link's key points. Frontrow uses only what you give it."
                aria-label="Details"
                className={cx(field, text, 'mt-3 resize-y leading-relaxed')}
              />
              <div className={cx('mt-3 flex flex-wrap items-center gap-x-4 gap-y-2', compact && 'gap-x-3')}>
                <Pills label="Style" value={style} onChange={setStyle} options={styles as string[]} compact={compact} />
                <Pills label="Length" value={length} onChange={setLength} options={POST_LENGTHS as unknown as string[]} compact={compact} />
                <Button variant="ember" className={cx('ml-auto', compact && 'h-8 px-3 text-[12.5px]')} busy={busy} onClick={write} disabled={!canWrite || !aiOk}
                  title={!aiOk ? 'The local AI (Ollama) isn\u2019t reachable' : !canWrite ? 'Type a topic or some details first' : undefined}>
                  {busy ? 'Writing…' : 'Write 3 versions'}
                </Button>
              </div>
              {!compact && <p className="mt-2 text-right font-mono text-[10.5px] text-ink-3">⌘ Enter</p>}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {error && <p className="rounded-xl border border-err/40 px-3 py-2 text-[12.5px] text-err">{error}</p>}

      {busy && partial.length > 0 && (
        <div className="grid gap-3" aria-live="polite">
          {partial.map((p, i) => (
            <article key={i} className={cx('rounded-2xl border border-dashed border-rule bg-surface', compact ? 'p-3' : 'p-5')}>
              <div className="kicker mb-2">{String(i + 1).padStart(2, '0')} · {p.angle}</div>
              <p className={cx('whitespace-pre-wrap leading-[1.6]', compact ? 'text-[12.5px]' : 'text-[14.5px]')}>{p.text}{i === partial.length - 1 && <span className="caret" />}</p>
            </article>
          ))}
        </div>
      )}
      {busy && partial.length === 0 && (
        <div className="grid gap-2" aria-live="polite">
          {[0, 1, 2].map((i) => <div key={i} className={cx('skeleton rounded-2xl', compact ? 'h-16' : 'h-24')} />)}
          <p className="kicker">Writing in your voice on this Mac. This can take up to a minute.</p>
        </div>
      )}

      {result && !busy && (
        <div className="grid gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="kicker truncate">“{result.topic}” · {result.style} · {result.length}</span>
            <button onClick={write} className="inline-flex shrink-0 items-center gap-1.5 text-[12px] font-medium text-ink-2 hover:text-ink" disabled={!aiOk}>
              <RotateCcw size={12} /> Rewrite
            </button>
          </div>
          {result.posts.map((p, i) => <Version key={`${result.id}-${i}`} platform={result.platform} angle={p.angle} initial={p.text} i={i} compact={compact} />)}
        </div>
      )}

      {recent.length > 0 && !busy && (
        <div>
          <div className="kicker mb-2 flex items-center gap-1.5"><History size={11} /> Recent</div>
          <ul className="flex flex-wrap gap-1.5">
            {recent.map((h) => (
              <li key={h.id}>
                <button
                  onClick={() => { setResult(h); setTopic(h.topic); setDetails(h.details || ''); setStyle(h.style); setLength(h.length); }}
                  className="max-w-[260px] truncate rounded-full border border-rule bg-surface px-2.5 py-1 text-[12px] text-ink-2 hover:border-ink-3 hover:text-ink"
                >
                  {h.topic}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Pills({ label, value, onChange, options, compact }: { label: string; value: string; onChange: (v: string) => void; options: string[]; compact: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label={label}>
      {!compact && <span className="mr-1 text-[12px] text-ink-3">{label}</span>}
      {options.map((o) => (
        <button
          key={o}
          role="radio"
          aria-checked={value === o}
          onClick={() => onChange(o)}
          className={cx(
            'rounded-full border px-2.5 font-medium transition-colors',
            compact ? 'h-6 text-[11px]' : 'h-7 text-[12px]',
            value === o ? 'border-ink bg-ink text-paper' : 'border-rule text-ink-2 hover:border-ink-3 hover:text-ink',
          )}
        >
          {o}
        </button>
      ))}
    </div>
  );
}

function Version({ platform, angle, initial, i, compact }: { platform: Platform; angle: string; initial: string; i: number; compact: boolean }) {
  const [text, setText] = useState(initial);
  const [saved, setSaved] = useState(false);
  const over = platform === 'x' && !/\n\s*\n\s*2\//.test(text) && text.length > 280;
  return (
    <motion.article
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: i * 0.06, duration: 0.28, ease: [0.2, 0.7, 0.2, 1] }}
      className={cx('rounded-2xl border border-rule bg-surface', compact ? 'p-3' : 'p-5')}
    >
      <div className="kicker mb-2">{String(i + 1).padStart(2, '0')} · {angle}</div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={Math.min(compact ? 9 : 16, Math.max(3, text.split('\n').length + Math.ceil(text.length / (compact ? 55 : 95))))}
        aria-label={`${angle} version`}
        className={cx('w-full resize-y bg-transparent leading-[1.6] text-ink focus:outline-none', compact ? 'text-[12.5px]' : 'text-[14.5px]')}
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className={cx('font-mono text-[11px] tabular', over ? 'text-err' : 'text-ink-3')}>{text.length}{platform === 'x' ? ' / 280' : ' chars'}</span>
        <span className="ml-auto" />
        {!compact && (
          <button
            onClick={async () => {
              await send({ type: 'own:samples', samples: [{ platform, kind: 'post', text }] }).catch(() => {});
              setSaved(true);
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded-[9px] px-2.5 text-[12.5px] font-medium text-ink-2 hover:bg-sunk hover:text-ink"
            title="Frontrow learns your voice from posts you publish"
          >
            <CheckCheck size={14} /> {saved ? 'Saved' : 'I posted this'}
          </button>
        )}
        <a href={composeUrl(platform, text)} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-[9px] border border-rule px-2.5 text-[12.5px] font-medium hover:border-ink-3">
          <CornerUpRight size={13} /> {compact ? 'Compose' : `Open ${platform === 'x' ? 'X' : 'LinkedIn'}`}
        </a>
        <CopyButton text={text} />
      </div>
    </motion.article>
  );
}
