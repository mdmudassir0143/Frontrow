// Rewrite buttons + 👍/👎 for a draft, for the popup and dashboard (the in-feed panel has its own CSS).
import { ThumbsDown, ThumbsUp, Undo2 } from 'lucide-react';
import { REWRITES } from '@/lib/prompts';
import type { Platform } from '@/lib/types';
import { useDraftTool } from './draftTool';
import { cx } from './dashboard/ui';

const LABEL: Record<string, string> = { Natural: 'More human', Shorter: 'Shorter', Warmer: 'Warmer', Funnier: 'Funnier', Expert: 'Expert', Question: '+ Question' };

export function DraftActions({ text, setText, angle, postId, platform, compact = false }: {
  text: string; setText: (t: string) => void; angle: string; postId?: string; platform?: Platform; compact?: boolean;
}) {
  const t = useDraftTool({ text, setText, angle, postId, platform });
  const chip = cx('inline-flex items-center gap-1 rounded-full border font-medium transition-colors disabled:opacity-45', compact ? 'h-6 px-2 text-[10.5px]' : 'h-7 px-2.5 text-[11.5px]');
  return (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Rewrite">
        {REWRITES.map((a) => (
          <button
            key={a}
            onClick={() => t.rewrite(a)}
            disabled={!!t.busy}
            className={cx(chip, t.busy === a ? 'border-ember text-ember' : 'border-rule text-ink-2 hover:border-ink-3 hover:text-ink')}
          >
            {t.busy === a ? 'Rewriting…' : LABEL[a]}
          </button>
        ))}
        {t.prev != null && !t.busy && (
          <button onClick={t.undo} className={cx(chip, 'border-transparent text-ink-2 hover:text-ink')}><Undo2 size={11} /> Undo</button>
        )}
        <span className="ml-auto inline-flex gap-0.5">
          {(['up', 'down'] as const).map((v) => (
            <button
              key={v}
              onClick={() => t.rate(v)}
              aria-label={v === 'up' ? 'Good draft' : 'Bad draft'}
              aria-pressed={t.vote === v}
              className={cx('inline-grid size-6 place-items-center rounded-[6px] transition-colors', t.vote === v ? 'bg-ember-soft text-ember' : 'text-ink-3 hover:bg-sunk hover:text-ink')}
            >
              {v === 'up' ? <ThumbsUp size={12} /> : <ThumbsDown size={12} />}
            </button>
          ))}
        </span>
      </div>
      {t.error && <p className="text-[11.5px] text-err">{t.error}</p>}
    </div>
  );
}
