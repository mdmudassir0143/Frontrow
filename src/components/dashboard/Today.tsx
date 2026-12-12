import { useLiveQuery } from 'dexie-react-hooks';
import { motion } from 'motion/react';
import { ArrowRight } from 'lucide-react';
import { db } from '@/lib/db';
import { todayKey } from '@/lib/engine';
import type { AIStatus } from '@/lib/ai';
import type { Settings } from '@/lib/types';
import { AIBanner } from './AIBanner';
import { Ideas } from './Ideas';
import { PostRow } from './PostRow';
import { Button, Callout, SectionHead } from './ui';
import { EMPTY_BRAND, brandIsEmpty, type Brand } from '@/lib/brand';
import { useKV, usePlatform, type Route } from './hooks';
import { Metrics } from './Metrics';
import { BestTime } from './BestTime';
import { Results } from './Results';
import { GoalCard } from '@/components/Goals';
import { Composer } from '@/components/Composer';

const DAY = 86_400_000;
const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
const word = (n: number) => (n < WORDS.length ? WORDS[n] : String(n));

export function Today({ settings, status, go }: { settings: Settings; status: AIStatus | null; go: (r: Route) => void }) {
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const installedAt = useKV<number>('installedAt', Date.now());
  const edition = Math.max(1, Math.floor((Date.now() - installedAt) / DAY) + 1);

  const [platform] = usePlatform();
  const brandEmpty = brandIsEmpty({ ...EMPTY_BRAND, ...useKV<Partial<Brand>>('brand', {}) });
  const data = useLiveQuery(async () => {
    const recent = await db.posts.where('lastSeen').above(Date.now() - 2 * DAY).toArray();
    const candidates = recent
      .filter((p) => p.platform === platform && !p.mine && !p.dismissed && !p.commented)
      .sort((a, b) => b.score - a.score);
    const ideas = (await db.suggestions.get(`ideas:${todayKey()}`))?.ideas ?? [];
    return {
      worth: candidates.filter((p) => p.score >= settings.hotThreshold),
      top: candidates.slice(0, 6),
      ideas: ideas.filter((i) => i.platform === platform).length,
    };
  }, [settings.hotThreshold, startOfDay, platform]);
  const name = platform === 'x' ? 'X' : 'LinkedIn';

  const worthN = data?.worth.length ?? 0;
  const ideasN = data?.ideas ?? 0;
  const empty = data && data.top.length === 0;

  return (
    <div className="grid gap-14">
      <header>
        <div className="kicker flex flex-wrap gap-x-3 gap-y-1">
          <span>{now.toLocaleDateString(undefined, { weekday: 'long' })}</span>
          <span className="text-rule">/</span>
          <span>{now.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</span>
          <span className="text-rule">/</span>
          <span>Edition {String(edition).padStart(3, '0')}</span>
        </div>
        <motion.h1
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: [0.2, 0.7, 0.2, 1] }}
          className="mt-4 max-w-[24ch] font-display text-[30px] leading-[1.12] tracking-[-0.03em] text-balance sm:text-[40px]"
        >
          {empty ? (
            <>Good {greeting()}{settings.name ? `, ${settings.name.split(' ')[0]}` : ''}. Your {name} feed is <span className="text-ink-3">quiet</span> so far.</>
          ) : (
            <>
              {word(ideasN)} {name} {ideasN === 1 ? 'idea' : 'ideas'} to post, and <span className="text-ember">{word(worthN).toLowerCase()} conversation{worthN === 1 ? '' : 's'}</span> worth joining.
            </>
          )}
        </motion.h1>

        <div className="mt-8 max-w-[860px]"><Composer platform={platform} aiOk={!!status?.ok} /></div>
        <div className="mt-8"><GoalCard settings={settings} platform={platform} /></div>
        <div className="mt-6"><Metrics platform={platform} settings={settings} /></div>
        <div className="mt-4"><BestTime platform={platform} /></div>
      </header>

      <AIBanner status={status} />
      {brandEmpty && (
        <Callout
          title="Tell Frontrow who you are as a brand"
          action={<Button variant="ember" onClick={() => go('brand')}>Set up my brand <ArrowRight size={14} /></Button>}
        >
          Your audience, the people you want to connect with, why you post and what you stand for. Replies and ideas then build your persona, not just a good reply.
        </Callout>
      )}

      <section>
        <SectionHead kicker="Your comments" title="Did it work?" />
        <Results platform={platform} />
      </section>

      <section>
        <SectionHead kicker="To post" title={`Today's ${name} ideas`} />
        <Ideas status={status} platform={platform} />
      </section>

      <section>
        <SectionHead
          kicker="To comment on"
          title="Join the conversation"
          aside={<Button variant="ghost" onClick={() => go('conversations')}>See all <ArrowRight size={14} /></Button>}
        />
        {empty ? (
          <EmptyFeed platform={platform} />
        ) : (
          <ul>{data?.top.map((p, i) => <PostRow key={p.id} post={p} settings={settings} index={i} />)}</ul>
        )}
      </section>
    </div>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening';
}

export function EmptyFeed({ platform }: { platform?: 'linkedin' | 'x' }) {
  return (
    <div className="grid gap-6 rounded-2xl border border-dashed border-rule p-8 sm:grid-cols-[1fr_1fr] sm:p-10">
      <div>
        <p className="font-display text-[19px] leading-tight">Scroll your feed for a few minutes.</p>
        <p className="mt-3 max-w-md text-[14px] leading-relaxed text-ink-2">
          Frontrow reads the posts you pass on {platform === 'x' ? 'X' : platform === 'linkedin' ? 'LinkedIn' : 'LinkedIn and X'}, learns what you stop on, and lists the best ones to comment on here. Tap “… more” or Comment on any post to get drafts right there.
          Nothing is posted for you.
        </p>
      </div>
      <div className="grid content-start gap-2">
 {platform !== 'x' && <a className="group flex items-center justify-between rounded-xl border border-rule bg-surface px-4 py-3 transition-colors hover:border-ink-3" href="https://www.linkedin.com/feed/" target="_blank" rel="noreferrer">
          <span className="font-medium">Open LinkedIn feed</span><ArrowRight size={16} className="transition-transform group-hover:translate-x-0.5" />
        </a>}
        {platform !== 'linkedin' && <a className="group flex items-center justify-between rounded-xl border border-rule bg-surface px-4 py-3 transition-colors hover:border-ink-3" href="https://x.com/home" target="_blank" rel="noreferrer">
          <span className="font-medium">Open X timeline</span><ArrowRight size={16} className="transition-transform group-hover:translate-x-0.5" />
        </a>}
      </div>
    </div>
  );
}
