import { useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Sparkles, Check, X as XIcon, ChevronDown } from 'lucide-react';
import {
  EMPTY_BRAND, brandBlock, brandIsEmpty, dismissBrandSuggestion, saveBrand,
  type Brand as BrandT, type BrandField, type BrandSuggestion,
} from '@/lib/brand';
import { brandChanged } from '@/lib/engine';
import { send } from '@/lib/messages';
import type { Settings } from '@/lib/types';
import { Button, Callout, Chip, PlatformMark, SectionHead, inputCls, useToast, cx } from './ui';
import { MultiSelect, Starters, type OptionGroup } from './MultiSelect';
import {
  AUDIENCE_STARTERS, BELIEF_STARTERS, COMMON_PILLARS, CONNECTIONS, DONTS, DOS, INTENTS, LINKEDIN_PERSONAS, MOTIVATIONS,
  PERSONALITY, POSITIONING_STARTERS, STORY_STARTERS, THINKING, X_PERSONAS,
} from './brandOptions';
import type { WeightMap } from '@/lib/db';
import { PROFESSIONS, professionById, professionLabel, type Profession } from '@/lib/professions';

/** Which profession suggestions feed which field, and how many to take for "Fill empty fields". */
const FROM_PROFESSION: [BrandField, (p: Profession) => string[], number][] = [
  ['pillars', (p) => p.pillars, 5],
  ['connections', (p) => p.connections, 4],
  ['connectionIntent', (p) => p.intents, 2],
  ['motivation', (p) => p.motivations, 2],
  ['thinking', (p) => p.thinking, 3],
  ['linkedinPersona', (p) => [p.linkedinPersona], 1],
  ['xPersona', (p) => [p.xPersona], 1],
];
import { useAction, useKV } from './hooks';

const LABEL: Record<BrandField, string> = {
  profession: 'Your profession', positioning: 'Known for', story: 'Your story and proof', audienceDetail: 'Your audience in detail', connections: 'People you want to connect with',
  connectionIntent: 'What those relationships are for', motivation: 'Why you post', pillars: 'Content pillars', beliefs: 'What you believe',
  thinking: 'How you think', personality: 'Personality', dos: 'Your brand always', donts: 'Your brand never',
  linkedinPersona: 'On LinkedIn you are', xPersona: 'On X you are',
};

/** The fields a brand needs before it can steer drafts well. */
const REQUIRED: BrandField[] = ['profession', 'positioning', 'audienceDetail', 'connections', 'motivation', 'pillars'];

/** Your brand brain: what you tell Frontrow, what it learned, and what every draft builds towards. */
export function Brand({ settings }: { settings: Settings }) {
  const toast = useToast();
  const saved = { ...EMPTY_BRAND, ...useKV<Partial<BrandT>>('brand', {}) };
  const suggestions = useKV<BrandSuggestion[]>('brandSuggestions', []);
  const interest = useKV<WeightMap>('interest', {});
  const learnedThemes = useKV<{ themes?: string[] } | null>('brandLearned', null)?.themes ?? [];
  // Pillar choices: your niche and what you engage with first, then common ones.
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
  const pillarOptions: OptionGroup[] = [
    { group: 'Your niche', items: settings.niche.split(/[,\n]/).map((x) => cap(x.trim())).filter(Boolean) },
    { group: 'From your activity', items: [...learnedThemes, ...Object.entries(interest).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([t]) => t)].map(cap) },
    { group: 'Common pillars', items: COMMON_PILLARS },
  ].filter((g) => g.items.length);
  const [d, setD] = useState<BrandT>(saved);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState(false);
  const savedKey = JSON.stringify(saved);
  useEffect(() => setD(saved), [savedKey]);
  const set = (k: BrandField, v: string) => setD((x) => ({ ...x, [k]: v }));
  const dirty = JSON.stringify(d) !== savedKey;
  const missing = REQUIRED.filter((k) => !d[k].trim());
  const canSave = dirty && !missing.length;
  const missingCls = (k: BrandField) => (missing.includes(k) ? 'border-amber/70' : '');
  /** Why Save is off when nothing is missing. */
  const status = missing.length ? null : !dirty ? (
    <span className="text-[12.5px] text-ink-3">All changes saved</span>
  ) : null;

  async function onSave() {
    setSaving(true);
    try {
      const { updatedAt: _u, ...rest } = d;
      await saveBrand(rest);
      await brandChanged();
      toast('Brand saved. New drafts will build it.');
    } finally {
      setSaving(false);
    }
  }

  // Open your own profile in a background tab, read it and fill what's empty; differences become suggestions.
  const fetchProfile = useAction(async (platform: 'linkedin' | 'x') => {
    const r = await send({ type: 'profile:fetch', platform });
    // Filled fields show up in the form on their own (it follows the saved brand).
    const brandFilled = r.filled.filter((k) => k.startsWith('brand.')).map((k) => k.slice(6) as BrandField);
    toast(`Read ${r.name}'s profile${r.posts ? ` and ${r.posts} post${r.posts === 1 ? '' : 's'}` : ''}${brandFilled.length ? `: filled ${brandFilled.map((k) => LABEL[k].toLowerCase()).join(', ')}` : ''}`);
  });

  const learn = useAction(async () => {
    await send({ type: 'brand:learn' });
    toast('Read your activity');
  });

  const text = (k: BrandField, placeholder: string, rows = 2) => (
    <textarea
      id={`brand-${k}`}
      className={cx(inputCls, rows > 2 ? 'min-h-[104px]' : 'min-h-[64px]', missingCls(k))}
      value={d[k]}
      onChange={(e) => set(k, e.target.value)}
      placeholder={placeholder}
    />
  );
  const prof = professionById(d.profession);
  /** Choices for a field: what suits your profession first, then everything else. */
  const tailored = (k: BrandField, options: (string | OptionGroup)[]) => {
    const pick = prof && FROM_PROFESSION.find(([f]) => f === k)?.[1](prof);
    return pick?.length ? [{ group: `Suggested for ${prof!.label}`, items: pick }, ...options] : options;
  };
  const multi = (k: BrandField, options: (string | OptionGroup)[], o: { sep?: 'comma' | 'line'; max?: number; placeholder?: string } = {}) => (
    <MultiSelect id={`brand-${k}`} value={d[k]} onChange={(v) => set(k, v)} options={tailored(k, options)} invalid={missing.includes(k)} {...o} />
  );
  /** Empty fields your profession can fill. */
  const fillable = prof ? FROM_PROFESSION.filter(([k]) => !d[k].trim()) : [];
  const fillFromProfession = () => {
    if (!prof) return;
    setD((x) => {
      const next = { ...x };
      for (const [k, get, n] of FROM_PROFESSION) {
        if (!x[k].trim()) next[k] = get(prof).slice(0, n).join(k === 'pillars' ? '\n' : ', ');
      }
      return next;
    });
    toast(`Filled ${fillable.length} field${fillable.length === 1 ? '' : 's'} for ${prof.label}. Adjust them, then Save brand.`);
  };
  const isOther = !!d.profession && !prof;
  const [otherOpen, setOtherOpen] = useState(false);
  const line = (k: BrandField, placeholder: string) => (
    <input id={`brand-${k}`} className={cx(inputCls, missingCls(k))} value={d[k]} onChange={(e) => set(k, e.target.value)} placeholder={placeholder} />
  );

  return (
    <div className="grid gap-12">
      <SectionHead
        kicker="Your brand brain: every reply, idea and post builds this"
        title="You, as a brand"
        aside={<>
          <Button busy={learn.busy} onClick={() => learn.run()}>{!learn.busy && <Sparkles size={14} />} Learn from my activity</Button>
          <Button variant="ember" busy={saving} disabled={!canSave} title={missing.length ? 'Fill in the required fields first' : !dirty ? 'No changes to save' : undefined} onClick={onSave}>Save brand</Button>
        </>}
      />

      {status && <div className="-mt-8 flex justify-end">{status}</div>}

      {learn.error && <Callout tone="warn" title="Couldn't read your activity">{learn.error.message}</Callout>}

      {brandIsEmpty(saved) && !suggestions.length && (
        <Callout title="Start with your profile, then make it yours">
          Open your own LinkedIn or X profile and click <b>Set up Frontrow from my profile</b>. Frontrow fills what it can from your
          headline, about and posts. Then fill in the rest below in your own words. The more specific you are, the more your drafts sound like you.
        </Callout>
      )}

      {suggestions.length > 0 && (
        <Group title="Suggestions" desc="From your profile and from what you actually do. Use one to put it in the form, then Save brand.">
          <ul className="grid gap-2">
            <AnimatePresence initial={false}>
              {suggestions.map((s) => (
                <motion.li
                  key={`${s.field}:${s.value}`}
                  layout
                  initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }}
                  className="flex items-start justify-between gap-4 rounded-xl border border-rule bg-surface px-4 py-3"
                >
                  <div className="min-w-0 text-[13.5px]">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{LABEL[s.field]}</span>
                      <Chip tone={s.from === 'profile' ? 'neutral' : 'moss'}>{s.from === 'profile' ? 'from profile' : 'from activity'}</Chip>
                    </div>
                    <p className="mt-1 whitespace-pre-line text-ink-2">{s.field === 'profession' ? professionLabel(s.value) : s.value}</p>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <Button onClick={async () => {
                      const cur = d[s.field].trim();
                      // Lists (pillars, beliefs) get the new lines added; everything else is replaced.
                      const merged = cur && (s.field === 'pillars' || s.field === 'beliefs')
                        ? [...new Set([...cur.split('\n'), ...s.value.split('\n')].map((x) => x.trim()).filter(Boolean))].join('\n')
                        : s.value;
                      set(s.field, merged);
                      await dismissBrandSuggestion(s);
                    }}><Check size={14} /> Use</Button>
                    <Button variant="ghost" aria-label="Dismiss" onClick={() => dismissBrandSuggestion(s)}><XIcon size={14} /></Button>
                  </div>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </Group>
      )}

      <Group title="Profession" desc="Tailors every choice below to what people in your role usually want, and tells the AI who you are.">
        <div className="grid gap-1.5">
          <span className="text-[13px] font-medium text-ink">{LABEL.profession}<span className="ml-0.5 text-ember" aria-label="required">*</span></span>
          <div role="radiogroup" aria-label="Your profession" id="brand-profession" tabIndex={-1} className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
            {PROFESSIONS.map((p) => {
              const on = d.profession === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => { set('profession', p.id); setOtherOpen(false); }}
                  className={cx(
                    'rounded-xl border px-3 py-2.5 text-left transition-colors',
                    on ? 'border-ember bg-ember-soft/60' : missing.includes('profession') ? 'border-amber/70 hover:border-ink-3' : 'border-rule hover:border-ink-3',
                  )}
                >
                  <div className={cx('text-[13.5px] font-medium', on && 'text-ember')}>{p.label}</div>
                  <div className="mt-0.5 text-[12px] leading-snug text-ink-3">{p.blurb}</div>
                </button>
              );
            })}
            <button
              type="button"
              role="radio"
              aria-checked={isOther || otherOpen}
              onClick={() => { setOtherOpen(true); if (prof) set('profession', ''); requestAnimationFrame(() => document.getElementById('brand-profession-other')?.focus()); }}
              className={cx('rounded-xl border border-dashed px-3 py-2.5 text-left transition-colors', isOther || otherOpen ? 'border-ember bg-ember-soft/60' : 'border-rule hover:border-ink-3')}
            >
              <div className={cx('text-[13.5px] font-medium', (isOther || otherOpen) && 'text-ember')}>Other</div>
              <div className="mt-0.5 text-[12px] leading-snug text-ink-3">Type your own</div>
            </button>
          </div>
          {(isOther || otherOpen) && (
            <input
              id="brand-profession-other"
              className={cx(inputCls, 'mt-1 max-w-sm')}
              value={prof ? '' : d.profession}
              onChange={(e) => set('profession', e.target.value)}
              placeholder="e.g. Lawyer, Teacher, Architect"
            />
          )}
        </div>
        {prof && fillable.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-rule p-3">
            <span className="text-[13px] text-ink-2">
              Start from what works for <b>{prof.label}</b>: fills {fillable.map(([k]) => LABEL[k].toLowerCase()).join(', ')}. Only empty fields; you can change everything.
            </span>
            <Button onClick={fillFromProfession}><Sparkles size={14} /> Fill empty fields</Button>
          </div>
        )}
      </Group>

      <Group title="Identity" desc="What people should think of when they see your name, and the real experience behind it.">
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-rule p-3">
          <span className="mr-auto text-[13px] text-ink-2">Fill from your profile automatically, or write it yourself below.</span>
          <Button busy={fetchProfile.busy} onClick={() => fetchProfile.run('linkedin')}>{!fetchProfile.busy && <PlatformMark platform="linkedin" size={15} />} Fetch from LinkedIn</Button>
          <Button busy={fetchProfile.busy} onClick={() => fetchProfile.run('x')}>{!fetchProfile.busy && <PlatformMark platform="x" size={15} />} Fetch from X</Button>
        </div>
        {fetchProfile.busy && <p className="text-[12.5px] text-ink-3">Opening your profile in a background tab and reading it. This takes up to 40 seconds, plus the AI.</p>}
        {fetchProfile.error && (
          <Callout tone="warn" title={fetchProfile.error.message}>{fetchProfile.error.help}</Callout>
        )}
        <F k="positioning" hint="One line. The reputation you're building.">
          {line('positioning', 'The engineer who makes AI agents reliable enough for production')}
          <Starters targetId="brand-positioning" items={POSITIONING_STARTERS} value={d.positioning} onChange={(v) => set('positioning', v)} />
        </F>
        <F k="story" hint="Roles, things you built, results. Drafts only use facts from here, and never plug them on posts that aren't about them.">
          {text('story', '8 years in backend. Led payments at a fintech (2M users). Now building an agent framework, open source.', 3)}
          <Starters targetId="brand-story" items={STORY_STARTERS} value={d.story} onChange={(v) => set('story', v)} />
        </F>
      </Group>

      <Group title="Audience and relationships" desc="Who you're talking to, and who you want to get to know. Posts by these people are ranked higher and get conversation-starting replies.">
        <F k="audienceDetail" hint={settings.audience ? `Short version in Settings: “${settings.audience}”. Here: who exactly, and what they care about or struggle with.` : 'Who exactly, and what they care about or struggle with.'}>
          {text('audienceDetail', 'CTOs at 10-50 person startups who want to ship AI features but worry about reliability and cost')}
          <Starters targetId="brand-audienceDetail" items={AUDIENCE_STARTERS} value={d.audienceDetail} onChange={(v) => set('audienceDetail', v)} />
        </F>
        <div className="grid gap-5 sm:grid-cols-2">
          <F k="connections" hint="Matched on each author's headline. Pick roles or type your own.">
            {multi('connections', CONNECTIONS, { placeholder: 'e.g. CTO, Founder' })}
          </F>
          <F k="connectionIntent" hint="What you want those relationships to become.">
            {multi('connectionIntent', INTENTS, { placeholder: 'e.g. Clients' })}
          </F>
        </div>
      </Group>

      <Group title="Motivation" desc="Why you're building a presence. Ideas are picked to move you towards it.">
        <F k="motivation" hint={settings.goals ? `Short version in Settings: “${settings.goals}”. Pick your goals, or type what success looks like.` : 'Pick your goals, or type what success looks like.'}>
          {multi('motivation', MOTIVATIONS, { placeholder: 'e.g. Get clients' })}
        </F>
      </Group>

      <Group title="Point of view" desc="What you stand for and how you reason. Replies on these topics come from your angle, so people start linking it with you.">
        <F k="pillars" hint="3-5 themes you want to own. Your niche and what you engage with are at the top.">
          {multi('pillars', pillarOptions, { sep: 'line', max: 5, placeholder: 'Choose up to 5' })}
        </F>
        <F k="beliefs" hint="Opinions you'd defend, one per line. The more specific, the more your replies sound like you.">
          {text('beliefs', 'Evals matter more than the model you pick\nMost teams add AI before they have a problem for it', 3)}
          <Starters targetId="brand-beliefs" items={BELIEF_STARTERS} value={d.beliefs} onChange={(v) => set('beliefs', v)} />
        </F>
        <F k="thinking" hint="How you reason and what you add to a conversation.">
          {multi('thinking', THINKING, { placeholder: 'e.g. First principles' })}
        </F>
      </Group>

      <Group title="Personality" desc="How you come across, on each network.">
        <F k="personality">{multi('personality', PERSONALITY, { placeholder: 'e.g. Curious, Direct' })}</F>
        <div className="grid gap-5 sm:grid-cols-2">
          <F k="dos">{multi('dos', DOS, { placeholder: 'e.g. Share real numbers' })}</F>
          <F k="donts">{multi('donts', DONTS, { placeholder: 'e.g. Hype' })}</F>
          <F k="linkedinPersona" hint="Empty = warm, professional, human.">{multi('linkedinPersona', LINKEDIN_PERSONAS, { placeholder: 'Default' })}</F>
          <F k="xPersona" hint="Empty = funny. Pick “Sharp and direct” or “Straight talk with no jokes” to turn the jokes off.">
            {multi('xPersona', X_PERSONAS, { placeholder: 'Default (funny)' })}
          </F>
        </div>
      </Group>

      <section className="border-t border-rule pt-8">
        <button className="flex items-center gap-2 text-[13px] font-medium text-ink-2 hover:text-ink" onClick={() => setPreview((p) => !p)}>
          <ChevronDown size={14} className={cx('transition-transform', preview && 'rotate-180')} /> What the AI reads about your brand
        </button>
        {preview && (
          <pre className="mt-4 whitespace-pre-wrap rounded-xl border border-rule bg-sunk p-4 font-mono text-[12px] leading-relaxed text-ink-2">
            {brandBlock(d, { audience: settings.audience, goals: settings.goals }) || 'Nothing yet. Fill in a few fields above.'}
          </pre>
        )}
      </section>

      {dirty && (
        <div className="sticky bottom-6 z-20 flex items-center justify-end gap-3">
          <Button variant="ember" busy={saving} disabled={!canSave} onClick={onSave}>Save brand</Button>
        </div>
      )}
    </div>
  );
}

/** A labelled field. A div, not a <label>: clicks on chips and options must not jump to the first button. */
function F({ k, hint, children }: { k: BrandField; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={`brand-${k}`} className="text-[13px] font-medium text-ink">
        {LABEL[k]}{REQUIRED.includes(k) && <span className="ml-0.5 text-ember" aria-label="required">*</span>}
      </label>
      {children}
      {hint && <span className="text-[12px] leading-snug text-ink-3">{hint}</span>}
    </div>
  );
}

function Group({ title, desc, children }: { title: string; desc: string; children: ReactNode }) {
  return (
    <section className="grid gap-6 border-t border-rule pt-8 lg:grid-cols-[240px_1fr] lg:gap-12">
      <div>
        <h3 className="font-display text-[17px] leading-tight">{title}</h3>
        <p className="mt-2 text-[13px] leading-relaxed text-ink-3">{desc}</p>
      </div>
      <div className="grid gap-5">{children}</div>
    </section>
  );
}
