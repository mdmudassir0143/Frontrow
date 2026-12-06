import { ArrowUpRight, Check, MessageCircle, Heart } from 'lucide-react';
import { hasResult, styleStats, toRevisit, whatWorksLine, type MyComment } from '@/lib/results';
import type { Platform } from '@/lib/types';
import { cx } from './ui';
import { timeAgo, useKV } from './hooks';

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** "Did it work?": your posted comments, how they did, and which reply styles work for you. */
export function Results({ platform }: { platform: Platform }) {
  const all = useKV<MyComment[]>('myComments', []);
  const mine = all.filter((c) => c.platform === platform).sort((a, b) => b.t - a.t);
  const name = platform === 'x' ? 'X' : 'LinkedIn';
  const done = mine.filter(hasResult);
  const stats = styleStats(mine).filter((s) => s.n > 0);
  // Name a winner only with some evidence (3+ results for that style).
  const best = [...stats].filter((s) => s.checked >= 3).sort((a, b) => b.authorRate - a.authorRate || b.avgLikes - a.avgLikes)[0];
  const revisit = toRevisit(mine).slice(0, 4);

  if (!mine.length) {
    return (
      <div className="rounded-2xl border border-dashed border-rule p-6 text-[13.5px] leading-relaxed text-ink-2">
        <p className="font-medium text-ink">No comments tracked on {name} yet.</p>
        <p className="mt-1">
          Post a comment from a Frontrow draft (Insert, then press {platform === 'x' ? 'Reply' : 'Comment'} on {name}). When you see that post again,
          Frontrow notes your comment's likes and whether the author replied, and shows which reply styles work best for you.
        </p>
      </div>
    );
  }

  const tiles: [string, string][] = [
    ['Comments posted', String(mine.length)],
    ['With a result', String(done.length)],
    ['Avg likes', done.length ? (done.reduce((a, c) => a + c.likes, 0) / done.length).toFixed(1) : '—'],
    ['Got replies', done.length ? pct(done.filter((c) => c.replies > 0).length / done.length) : '—'],
    ['Author replied', done.length ? pct(done.filter((c) => c.authorReplied).length / done.length) : '—'],
  ];

  return (
    <div className="grid gap-4">
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-rule bg-rule sm:grid-cols-5">
        {tiles.map(([label, v]) => (
          <div key={label} className="bg-paper px-5 py-4">
            <dt className="kicker">{label}</dt>
            <dd className="mt-2.5 font-display text-[24px] leading-none tabular">{v}</dd>
          </div>
        ))}
      </dl>

      {best && (
        <p className="rounded-xl border border-rule bg-surface px-4 py-3 text-[13.5px] text-ink-2">
          <span className="kicker mr-2 text-ember">Works for you</span>
          <b className="font-medium text-ink">{best.style}</b> replies: the author replied {pct(best.authorRate)} of the time, {best.avgLikes.toFixed(1)} likes on average
          ({best.checked} comments).{whatWorksLine(mine) ? ' New drafts lean this way.' : ''}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <div className="overflow-hidden rounded-2xl border border-rule bg-surface">
          <table className="w-full text-[13px]">
            <caption className="px-5 pt-4 text-left text-[13px] font-medium">By reply style</caption>
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-[0.06em] text-ink-3">
                <th className="px-5 py-2 font-medium">Style</th>
                <th className="px-2 py-2 text-right font-medium">Posted</th>
                <th className="px-2 py-2 text-right font-medium">Avg likes</th>
                <th className="px-2 py-2 text-right font-medium">Replies</th>
                <th className="px-5 py-2 text-right font-medium">Author</th>
              </tr>
            </thead>
            <tbody>
              {stats.map((s) => (
                <tr key={s.style} className={cx('border-t border-rule tabular', best?.style === s.style && 'bg-ember-soft/40')}>
                  <td className="px-5 py-2.5 font-medium">{s.style}</td>
                  <td className="px-2 py-2.5 text-right">{s.n}</td>
                  <td className="px-2 py-2.5 text-right">{s.checked ? s.avgLikes.toFixed(1) : '—'}</td>
                  <td className="px-2 py-2.5 text-right">{s.checked ? pct(s.replyRate) : '—'}</td>
                  <td className="px-5 py-2.5 text-right">{s.checked ? pct(s.authorRate) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-5 pb-4 pt-2 text-[11.5px] text-ink-3">Results count once you've seen the post again at least 6 hours after commenting.</p>
        </div>

        <div className="rounded-2xl border border-rule bg-surface p-5">
          <div className="text-[13px] font-medium">Recent comments</div>
          <ul className="mt-3 grid gap-3">
            {mine.slice(0, 6).map((c) => (
              <li key={c.id} className="grid gap-1">
                <p className="line-clamp-2 text-[13px] leading-snug">{c.text}</p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-ink-3">
                  <span>on {c.postAuthor || 'a post'} · {timeAgo(c.t)}</span>
                  <span className="rounded bg-sunk px-1.5 py-0.5 text-[10.5px] text-ink-2">{c.style}{c.edited ? ' · edited' : ''}</span>
                  {hasResult(c) ? (
                    <>
                      <span className="inline-flex items-center gap-1"><Heart size={11} /> {c.likes}</span>
                      <span className="inline-flex items-center gap-1"><MessageCircle size={11} /> {c.replies}</span>
                      {c.authorReplied && <span className="inline-flex items-center gap-1 font-medium text-ember"><Check size={11} /> author replied</span>}
                    </>
                  ) : (
                    <span>no result yet</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {revisit.length > 0 && (
        <div className="rounded-2xl border border-rule bg-surface p-5">
          <div className="text-[13px] font-medium">Check these</div>
          <p className="mt-0.5 text-[12.5px] text-ink-3">Open each post once so Frontrow can see how your comment did.</p>
          <ul className="mt-3 grid gap-2">
            {revisit.map((c) => (
              <li key={c.id}>
                <a href={c.postUrl} target="_blank" rel="noreferrer" className="group flex items-center justify-between gap-3 rounded-xl border border-rule px-3.5 py-2.5 text-[13px] transition-colors hover:border-ink-3">
                  <span className="min-w-0 truncate"><span className="text-ink-3">{c.postAuthor || 'Post'}:</span> {c.text}</span>
                  <ArrowUpRight size={14} className="shrink-0 text-ink-3 transition-transform group-hover:-translate-y-px group-hover:translate-x-px" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
