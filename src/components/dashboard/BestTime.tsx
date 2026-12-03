import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/db';
import { BLOCKS, DAYS, MIN_SAMPLES, bestTime, blockLabel, type Cell } from '@/lib/besttime';
import type { Platform } from '@/lib/types';
import { cx } from './ui';

/** Weekday × time-of-day heatmap of how fast posts pick up engagement. One hue, light to dark. */
export function BestTime({ platform }: { platform: Platform }) {
  const data = useLiveQuery(async () => bestTime(await db.posts.where('platform').equals(platform).toArray(), platform), [platform]);
  const [hover, setHover] = useState<Cell | null>(null);
  const name = platform === 'x' ? 'X' : 'LinkedIn';
  if (!data) return null;
  const ready = data.samples >= MIN_SAMPLES;
  const maxLift = Math.max(1.5, ...data.cells.map((c) => c.lift ?? 0));
  const level = (c: Cell) => (c.lift == null ? -1 : Math.min(4, Math.floor((c.lift / maxLift) * 5)));
  const fill = ['bg-ember/10', 'bg-ember/25', 'bg-ember/45', 'bg-ember/70', 'bg-ember'];
  const readout = hover ?? data.best[0] ?? null;

  return (
    <figure className="rounded-2xl border border-rule bg-surface p-5">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-[13px] font-medium">Best time to post on {name}</span>
        <span className="font-mono text-[11px] text-ink-3 tabular">
          {data.samples} posts{data.own ? ` · ${data.own} yours` : ''} · your time zone
        </span>
      </figcaption>

      {!ready ? (
        <div className="mt-4">
          <p className="text-[13px] leading-relaxed text-ink-2">
            Learning from posts in your feed: <b className="font-medium text-ink">{data.samples} of {MIN_SAMPLES}</b> needed.
            Frontrow notes when each post went up and how fast it picked up likes and comments.
          </p>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-rule">
            <div className="h-full rounded-full bg-ember transition-[width] duration-500" style={{ width: `${Math.min(100, (data.samples / MIN_SAMPLES) * 100)}%` }} />
          </div>
        </div>
      ) : (
        <>
          <div className="mt-1 h-5 text-[12px] text-ink-2" aria-live="polite">
            {readout && readout.lift != null
              ? <><span className="font-medium text-ink">{DAYS[readout.day]} {blockLabel(readout.block)}</span> · {readout.lift.toFixed(1)}× typical engagement · {readout.n} posts</>
              : hover ? <>{DAYS[hover.day]} {blockLabel(hover.block)} · not enough posts yet</> : null}
          </div>
          <div className="mt-3 grid grid-cols-[34px_repeat(8,1fr)] gap-[2px]" onMouseLeave={() => setHover(null)} role="grid" aria-label={`Engagement by weekday and time on ${name}`}>
            <span />
            {Array.from({ length: BLOCKS }, (_, b) => (
              <span key={b} className="pb-1 pl-0.5 text-left font-mono text-[9.5px] text-ink-3">{b % 2 === 0 ? blockLabel(b).split('–')[0] : ''}</span>
            ))}
            {DAYS.map((d, day) => (
              <Row key={d} label={d}>
                {data.cells.filter((c) => c.day === day).map((c) => (
                  <div
                    key={c.block}
                    role="gridcell"
                    aria-label={`${d} ${blockLabel(c.block)}: ${c.lift == null ? 'not enough data' : `${c.lift.toFixed(1)} times typical`}`}
                    onMouseEnter={() => setHover(c)}
                    className={cx(
                      'h-6 rounded-[4px] transition-[outline] duration-100',
                      level(c) < 0 ? 'bg-sunk' : fill[level(c)],
                      hover === c && 'outline outline-2 outline-offset-1 outline-ink',
                      data.best.includes(c) && hover !== c && 'outline outline-1 outline-offset-1 outline-ember',
                    )}
                  />
                ))}
              </Row>
            ))}
          </div>
          <div className="mt-3 flex items-center justify-between gap-3 text-[11px] text-ink-3">
            <span className="flex items-center gap-1.5">
              Less <span className="flex gap-[2px]">{fill.map((f) => <span key={f} className={cx('h-2.5 w-4 rounded-[3px]', f)} />)}</span> More
            </span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[3px] bg-sunk" /> Not enough data</span>
          </div>
          {data.best.length > 0 && (
            <p className="mt-4 border-t border-rule pt-3 text-[13px] leading-relaxed text-ink-2">
              <span className="kicker mr-2 text-ember">Try</span>
              {data.best.map((c, i) => (
                <span key={i}>{i > 0 && (i === data.best.length - 1 ? ' or ' : ', ')}<b className="font-medium text-ink">{DAYS[c.day]} {blockLabel(c.block)}</b></span>
              ))}
              . Posts there picked up {data.best[0].lift!.toFixed(1)}× the usual engagement.
            </p>
          )}
        </>
      )}
    </figure>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <span className="self-center font-mono text-[10.5px] text-ink-3">{label}</span>
      {children}
    </>
  );
}
