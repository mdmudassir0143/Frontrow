import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AnimatePresence, motion } from 'motion/react';
import { Download, Upload, Trash2, Plus, X as XIcon, Sparkles, Pin } from 'lucide-react';
import { db, kvGet, kvSet, type WeightMap } from '@/lib/db';
import { addVoiceSamples, EMPTY_VOICE } from '@/lib/memory';
import { send } from '@/lib/messages';
import { exportMemory, importMemory, forgetEverything, rescoreAll } from '@/lib/engine';
import type { Platform, Settings, VoiceProfile } from '@/lib/types';
import { Button, Chip, PlatformMark, SectionHead, Toggle, inputCls, useToast, cx } from './ui';
import { useAction, useKV, timeAgo } from './hooks';

export function Memory({ settings, save }: { settings: Settings; save: (p: Partial<Settings>) => Promise<Settings> }) {
  const toast = useToast();
  const interest = useKV<WeightMap>('interest', {});
  const affinity = useKV<WeightMap>('affinity', {});
  const voice = { ...EMPTY_VOICE, ...useKV<VoiceProfile>('voiceProfile', EMPTY_VOICE) };
  const last = useKV<number>('lastConsolidation', 0);
  const counts = useLiveQuery(async () => ({
    events: await db.events.count(),
    posts: await db.posts.count(),
    voice: await db.voice.count(),
    edits: await db.edits.count(),
  }), []);

  const relearn = useAction(async () => {
    // Through the background worker: the AI runs one request at a time, with what you're waiting for first.
    const r = await send({ type: 'memory:relearn' });
    toast(r.voiceError ? `Profiles updated. Voice: ${r.voiceError}` : 'Memory refreshed');
  });

  return (
    <div className="grid gap-14">
      <SectionHead
        kicker="Everything Frontrow knows about you — stored only on this Mac"
        title="Memory"
        aside={<Button variant="primary" busy={relearn.busy} onClick={() => relearn.run()}>{!relearn.busy && <Sparkles size={14} />} Re-learn now</Button>}
      />

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-rule bg-rule sm:grid-cols-5">
        {[
          ['Signals logged', counts?.events],
          ['Posts seen', counts?.posts],
          ['Your writing', counts?.voice],
          ['Edits learned', counts?.edits],
          ['Last re-learn', last ? `${timeAgo(last)} ago` : 'never'],
        ].map(([l, n]) => (
          <div key={l as string} className="bg-paper px-5 py-4">
            <dt className="kicker">{l}</dt>
            <dd className="mt-2 font-mono text-[22px] leading-none tabular">{n ?? '—'}</dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-14 xl:grid-cols-2">
        <WeightList
          kicker="What you care about"
          title="Topics"
          data={interest}
          empty="Scroll your feed — topics appear as you linger on, like and comment on posts."
          onRemove={async (t) => {
            const blocked = await kvGet<string[]>('blockedTopics', []);
            await kvSet('blockedTopics', [...new Set([...blocked, t])]);
            const cur = await kvGet<WeightMap>('interest', {});
            delete cur[t];
            await kvSet('interest', cur);
            await rescoreAll();
          }}
          onAdd={async (t) => {
            const key = t.trim().toLowerCase();
            if (!key) return;
            const pinned = await kvGet<WeightMap>('pinnedInterest', {});
            await kvSet('pinnedInterest', { ...pinned, [key]: 10 });
            const cur = await kvGet<WeightMap>('interest', {});
            await kvSet('interest', { ...cur, [key]: (cur[key] || 0) + 10 });
            const blocked = await kvGet<string[]>('blockedTopics', []);
            await kvSet('blockedTopics', blocked.filter((b) => b !== key));
            await rescoreAll();
          }}
        />
        <WeightList
          kicker="Who you engage with"
          title="People"
          data={affinity}
          empty="People you like, comment on and linger on will show up here."
          onRemove={async (a) => {
            const blocked = await kvGet<string[]>('blockedAuthors', []);
            await kvSet('blockedAuthors', [...new Set([...blocked, a])]);
            const cur = await kvGet<WeightMap>('affinity', {});
            delete cur[a];
            await kvSet('affinity', cur);
            await rescoreAll();
          }}
        />
      </div>

      <VoiceSection voice={voice} />
      <Samples />

      <section>
        <SectionHead kicker="Your data" title="Control" />
        <div className="grid gap-3">
          <Row title="Record while I browse" desc="When off, Frontrow still suggests, but nothing new is saved.">
            <Toggle checked={!settings.paused} onChange={(on) => save({ paused: !on })} label="Record while I browse" />
          </Row>
          <Row title="Export memory" desc="A JSON backup of everything (your API key is left out).">
            <Button
              onClick={async () => {
                const blob = new Blob([JSON.stringify(await exportMemory(), null, 2)], { type: 'application/json' });
                const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `frontrow-memory-${new Date().toISOString().slice(0, 10)}.json` });
                a.click();
                URL.revokeObjectURL(a.href);
              }}
            >
              <Download size={14} /> Export
            </Button>
          </Row>
          <ImportRow />
          <ForgetRow />
        </div>
      </section>
    </div>
  );
}

function Row({ title, desc, children }: { title: string; desc: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 rounded-2xl border border-rule bg-surface px-5 py-4">
      <div>
        <div className="font-medium">{title}</div>
        <div className="text-[13px] text-ink-3">{desc}</div>
      </div>
      {children}
    </div>
  );
}

function WeightList({ kicker, title, data, empty, onRemove, onAdd }: {
  kicker: string; title: string; data: WeightMap; empty: string; onRemove: (k: string) => void; onAdd?: (k: string) => void;
}) {
  const [draft, setDraft] = useState('');
  const rows = Object.entries(data).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 24);
  const max = rows[0]?.[1] || 1;
  return (
    <section>
      <SectionHead kicker={kicker} title={title} />
      {onAdd && (
        <form
          className="mb-4 flex gap-2"
          onSubmit={(e) => { e.preventDefault(); onAdd(draft); setDraft(''); }}
        >
          <input className={inputCls} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Pin a topic you want more of, e.g. “product design”" />
          <Button type="submit" variant="quiet" disabled={!draft.trim()}><Pin size={14} /> Pin</Button>
        </form>
      )}
      {rows.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-rule p-6 text-[13.5px] text-ink-3">{empty}</p>
      ) : (
        <ul className="grid gap-0.5">
          <AnimatePresence initial={false}>
            {rows.map(([k, v]) => (
              <motion.li
                key={k}
                layout
                exit={{ opacity: 0, x: -8 }}
                className="group grid grid-cols-[minmax(0,1fr)_120px_32px] items-center gap-4 rounded-lg px-2 py-1.5 hover:bg-sunk"
              >
                <span className="truncate text-[14px]">{k}</span>
                <span className="flex items-center gap-2">
                  <span className="h-[5px] flex-1 overflow-hidden rounded-full bg-rule">
                    <motion.span className="block h-full rounded-full bg-ember" initial={{ width: 0 }} animate={{ width: `${(v / max) * 100}%` }} transition={{ duration: 0.6, ease: [0.2, 0.7, 0.2, 1] }} />
                  </span>
                  <span className="w-9 text-right font-mono text-[11px] text-ink-3 tabular">{v.toFixed(1)}</span>
                </span>
                <button
                  onClick={() => onRemove(k)}
                  className="inline-grid size-7 place-items-center rounded-md text-ink-3 opacity-0 transition hover:bg-rule hover:text-ink group-hover:opacity-100 focus-visible:opacity-100"
                  aria-label={`Forget ${k}`}
                  title="Forget & don't learn this again"
                >
                  <XIcon size={14} />
                </button>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
    </section>
  );
}

function VoiceSection({ voice }: { voice: VoiceProfile }) {
  const [rule, setRule] = useState('');
  const [profile, setProfile] = useState<string | null>(null);
  const update = async (patch: Partial<VoiceProfile>) => kvSet('voiceProfile', { ...voice, ...patch });

  return (
    <section>
      <SectionHead kicker="How you write" title="Voice" />
      <div className="grid gap-8 lg:grid-cols-[1.3fr_1fr]">
        <div>
          <div className="kicker mb-3">Profile {voice.updatedAt ? `· learned ${timeAgo(voice.updatedAt)} ago` : ''}</div>
          <textarea
            value={profile ?? voice.profile}
            onChange={(e) => setProfile(e.target.value)}
            onBlur={() => { if (profile !== null) update({ profile }); setProfile(null); }}
            rows={6}
            placeholder="Not learned yet. Add at least 3 of your own posts or comments (below, or with “Learn my voice” on your profile page), then press Re-learn now."
            className={cx(inputCls, 'resize-y text-[15px] leading-[1.6]')}
          />
          <p className="mt-2 text-[12px] text-ink-3">Edit freely — this is exactly what the AI is told about your style.</p>
        </div>
        <div className="grid content-start gap-5">
          <RuleList title="Your rules" rules={voice.userRules} onRemove={(r) => update({ userRules: voice.userRules.filter((x) => x !== r) })} tone="ember" />
          <form
            className="flex gap-2"
            onSubmit={(e) => { e.preventDefault(); if (rule.trim()) update({ userRules: [...voice.userRules, rule.trim()] }); setRule(''); }}
          >
            <input className={inputCls} value={rule} onChange={(e) => setRule(e.target.value)} placeholder="e.g. Never use the word “leverage”" />
            <Button type="submit" variant="quiet" disabled={!rule.trim()}><Plus size={14} /> Add</Button>
          </form>
          <RuleList title="Learned from your writing" rules={voice.rules} onRemove={(r) => update({ rules: voice.rules.filter((x) => x !== r) })} />
          <RuleList title="Learned from your edits" rules={voice.autoRules} onRemove={(r) => update({ autoRules: voice.autoRules.filter((x) => x !== r) })} tone="moss" />
        </div>
      </div>
    </section>
  );
}

function RuleList({ title, rules, onRemove, tone = 'neutral' }: { title: string; rules: string[]; onRemove: (r: string) => void; tone?: 'neutral' | 'ember' | 'moss' }) {
  return (
    <div>
      <div className="kicker mb-2">{title}</div>
      {rules.length === 0 ? (
        <p className="text-[13px] text-ink-3">None yet.</p>
      ) : (
        <ul className="grid gap-1.5">
          {rules.map((r) => (
            <li key={r} className="group flex items-start gap-2 text-[13.5px] leading-snug">
              <span className={cx('mt-[7px] size-1.5 shrink-0 rounded-full', tone === 'ember' ? 'bg-ember' : tone === 'moss' ? 'bg-moss' : 'bg-ink-3')} />
              <span className="flex-1">{r}</span>
              <button onClick={() => onRemove(r)} className="text-ink-3 opacity-0 transition group-hover:opacity-100 hover:text-ink focus-visible:opacity-100" aria-label={`Remove rule ${r}`}>
                <XIcon size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Samples() {
  const samples = useLiveQuery(() => db.voice.orderBy('t').reverse().limit(30).toArray(), []);
  const [text, setText] = useState('');
  const [platform, setPlatform] = useState<Platform>('linkedin');
  const toast = useToast();
  return (
    <section>
      <SectionHead kicker="What the AI imitates" title="Your writing" />
      <form
        className="mb-6 grid gap-3 rounded-2xl border border-rule bg-surface p-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const n = await addVoiceSamples([{ platform, kind: 'post', text }]);
          setText('');
          toast(n ? 'Added to your writing samples' : 'Already saved (or too short)');
        }}
      >
        <textarea className="min-h-[88px] w-full resize-y bg-transparent text-[14px] leading-relaxed focus:outline-none" value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste one of your past posts or comments…" />
        <div className="flex items-center gap-2">
          {(['linkedin', 'x'] as const).map((p) => (
            <button type="button" key={p} onClick={() => setPlatform(p)} className={cx('flex items-center gap-1.5 rounded-lg px-2 py-1 text-[12.5px]', platform === p ? 'bg-sunk text-ink' : 'text-ink-3')}>
              <PlatformMark platform={p} /> {p === 'x' ? 'X' : 'LinkedIn'}
            </button>
          ))}
          <Button type="submit" variant="primary" className="ml-auto" disabled={text.trim().length < 15}><Plus size={14} /> Add sample</Button>
        </div>
      </form>
      {samples?.length === 0 && <p className="text-[13.5px] text-ink-3">No samples yet. Visit your own LinkedIn or X profile and press “Learn my voice from this page”, or paste posts above.</p>}
      <ul className="grid gap-3 md:grid-cols-2">
        {samples?.map((s) => (
          <li key={s.id} className="group relative rounded-2xl border border-rule bg-surface p-4">
            <div className="mb-2 flex items-center gap-2">
              <PlatformMark platform={s.platform} />
              <Chip>{s.kind}</Chip>
              <span className="font-mono text-[11px] text-ink-3">{timeAgo(s.t)} ago</span>
              <button onClick={() => db.voice.delete(s.id)} className="ml-auto text-ink-3 opacity-0 transition group-hover:opacity-100 hover:text-err focus-visible:opacity-100" aria-label="Delete sample">
                <Trash2 size={14} />
              </button>
            </div>
            <p className="line-clamp-4 whitespace-pre-line text-[13.5px] leading-relaxed text-ink-2">{s.text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ImportRow() {
  const ref = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const imp = useAction(async (file: File) => {
    await importMemory(JSON.parse(await file.text()));
    toast('Memory imported');
  });
  return (
    <Row title="Import memory" desc={imp.error ? imp.error.message : 'Merge a Frontrow backup into this one.'}>
      <input ref={ref} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && imp.run(e.target.files[0])} />
      <Button busy={imp.busy} onClick={() => ref.current?.click()}>{!imp.busy && <Upload size={14} />} Import</Button>
    </Row>
  );
}

function ForgetRow() {
  const [armed, setArmed] = useState(false);
  const toast = useToast();
  return (
    <Row title="Forget everything" desc="Deletes all posts, signals, voice and suggestions. Your settings stay.">
      {armed ? (
        <div className="flex gap-2">
          <Button variant="ghost" onClick={() => setArmed(false)}>Cancel</Button>
          <Button variant="danger" onClick={async () => { await forgetEverything(); setArmed(false); toast('Memory wiped'); }}>
            <Trash2 size={14} /> Yes, delete it all
          </Button>
        </div>
      ) : (
        <Button onClick={() => setArmed(true)}><Trash2 size={14} /> Forget…</Button>
      )}
    </Row>
  );
}
