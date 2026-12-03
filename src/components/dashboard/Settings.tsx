import { useEffect, useState, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import type { AIStatus } from '@/lib/ai';
import type { Settings } from '@/lib/types';
import { rescoreAll } from '@/lib/engine';
import { AIBanner } from './AIBanner';
import { Button, Field, SectionHead, inputCls, useToast, cx, Code, Toggle } from './ui';

export function SettingsView({ settings, save, status, refreshStatus }: {
  settings: Settings; save: (p: Partial<Settings>) => Promise<Settings>; status: AIStatus | null; refreshStatus: () => void;
}) {
  const [d, setD] = useState(settings);
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  useEffect(() => setD(settings), [JSON.stringify(settings)]);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setD((x) => ({ ...x, [k]: v }));
  const dirty = JSON.stringify(d) !== JSON.stringify(settings);

  async function onSave() {
    setSaving(true);
    try {
      const feeds = d.rssFeeds.split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
      if (feeds.length) {
        const origins = [...new Set(feeds.map((f) => { try { return `${new URL(f).origin}/*`; } catch { return null; } }).filter(Boolean))] as string[];
        if (origins.length) await browser.permissions.request({ origins }).catch(() => false);
      }
      await save(d);
      await rescoreAll();
      refreshStatus();
      toast('Settings saved');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-12">
      <SectionHead
        kicker="Preferences"
        title="Settings"
        aside={<Button variant="ember" busy={saving} disabled={!dirty} onClick={onSave}>Save changes</Button>}
      />

      <Group title="About you" desc="Used in every prompt so drafts sound like you and target the right people.">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Name"><input className={inputCls} value={d.name} onChange={(e) => set('name', e.target.value)} /></Field>
          <Field label="Languages you post in"><input className={inputCls} value={d.languages} onChange={(e) => set('languages', e.target.value)} /></Field>
          <Field label="LinkedIn profile URL" hint="So Frontrow can recognise your own posts."><input className={inputCls} value={d.linkedinUrl} onChange={(e) => set('linkedinUrl', e.target.value)} placeholder="https://www.linkedin.com/in/you" /></Field>
          <Field label="X handle"><input className={inputCls} value={d.xHandle} onChange={(e) => set('xHandle', e.target.value)} placeholder="@you" /></Field>
        </div>
        <Field label="Your niche / topics" hint="Comma separated. These are boosted when scoring posts and trends.">
          <textarea className={cx(inputCls, 'min-h-[72px]')} value={d.niche} onChange={(e) => set('niche', e.target.value)} placeholder="AI products, startups, frontend engineering" />
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Who you want to reach"><input className={inputCls} value={d.audience} onChange={(e) => set('audience', e.target.value)} placeholder="Founders and hiring managers" /></Field>
          <Field label="Your goal"><input className={inputCls} value={d.goals} onChange={(e) => set('goals', e.target.value)} placeholder="Get freelance clients" /></Field>
          <Field label="Tone"><input className={inputCls} value={d.tone} onChange={(e) => set('tone', e.target.value)} /></Field>
          <Field label="Never talk about"><input className={inputCls} value={d.avoid} onChange={(e) => set('avoid', e.target.value)} placeholder="Politics, crypto" /></Field>
        </div>
      </Group>

      <Group title="AI" desc="Runs on this Mac with Ollama by default. Nothing about you leaves the machine.">
        <AIBanner status={status} />
        <div className="flex flex-wrap gap-2">
          {(['ollama', 'gemini'] as const).map((p) => (
            <button
              key={p}
              onClick={() => set('provider', p)}
              className={cx('rounded-xl border px-4 py-3 text-left transition-colors', d.provider === p ? 'border-ink bg-surface' : 'border-rule hover:border-ink-3')}
            >
              <div className="font-medium">{p === 'ollama' ? 'Ollama — local' : 'Gemini — cloud'}</div>
              <div className="text-[12.5px] text-ink-3">{p === 'ollama' ? 'Free, private, unlimited' : 'Free tier, better drafts, sends text to Google'}</div>
            </button>
          ))}
        </div>
        {d.provider === 'ollama' ? (
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Posts & ideas model" hint={<>Quality first. Auto picks the best installed. Recommended: <Code>{d.preferredModel}</Code></>}>
              <select className={inputCls} value={d.chatModel} onChange={(e) => set('chatModel', e.target.value)}>
                <option value="">Auto{status?.chatModel ? ` (${status.chatModel})` : ''}</option>
                {status?.models?.filter((m) => !/embed/i.test(m)).map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </Field>
            <Field label="Comment drafts model" hint="Speed first, so drafts appear in seconds while you scroll.">
              <select className={inputCls} value={d.commentModel} onChange={(e) => set('commentModel', e.target.value)}>
                <option value="">Auto, fast{status?.fastModel ? ` (${status.fastModel})` : ''}</option>
                <option value="same">Same as posts (slower, better)</option>
                {status?.models?.filter((m) => !/embed/i.test(m)).map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </Field>
            <Field label="Memory model (embeddings)">
              <select className={inputCls} value={d.embedModel} onChange={(e) => set('embedModel', e.target.value)}>
                <option value="">Auto{status?.embedModel ? ` (${status.embedModel})` : ''}</option>
                {status?.models?.filter((m) => /embed/i.test(m)).map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </Field>
            <Field label="Ollama address"><input className={inputCls} value={d.ollamaUrl} onChange={(e) => set('ollamaUrl', e.target.value)} /></Field>
            <div className="flex items-end"><Button onClick={refreshStatus}><RefreshCw size={14} /> Check connection</Button></div>
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Gemini API key" hint="Free from aistudio.google.com. Stored only in this browser."><input type="password" className={inputCls} value={d.geminiKey} onChange={(e) => set('geminiKey', e.target.value)} /></Field>
            <Field label="Gemini model"><input className={inputCls} value={d.geminiModel} onChange={(e) => set('geminiModel', e.target.value)} /></Field>
          </div>
        )}
      </Group>

      <Group title="Trends" desc="Free public sources, checked every few hours when you're online.">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Google Trends region" hint="Two-letter country code, e.g. US, IN, GB, AE."><input className={inputCls} value={d.trendsRegion} onChange={(e) => set('trendsRegion', e.target.value.toUpperCase().slice(0, 2))} /></Field>
          <Field label="Subreddits" hint="Comma separated, e.g. startups, webdev"><input className={inputCls} value={d.subreddits} onChange={(e) => set('subreddits', e.target.value)} /></Field>
        </div>
        <Field label="RSS feeds" hint="One per line. Chrome will ask permission to read each site.">
          <textarea className={cx(inputCls, 'min-h-[72px] font-mono text-[12.5px]')} value={d.rssFeeds} onChange={(e) => set('rssFeeds', e.target.value)} placeholder="https://example.com/feed.xml" />
        </Field>
      </Group>

      <Group title="Scoring" desc="How Frontrow decides which posts are worth your comment.">
        <Field label={`“Worth a comment” threshold — ${d.hotThreshold}`}>
          <input type="range" min={30} max={90} value={d.hotThreshold} onChange={(e) => set('hotThreshold', +e.target.value)} className="accent-[var(--color-ember)]" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-5">
          {(Object.keys(d.weights) as (keyof Settings['weights'])[]).map((k) => (
            <Field key={k} label={`${{ topic: 'Topic match', recency: 'Freshness', velocity: 'Rising', crowd: 'Few comments', author: 'Known author' }[k]} · ${Math.round(d.weights[k] * 100)}`}>
              <input type="range" min={0} max={60} value={Math.round(d.weights[k] * 100)} onChange={(e) => set('weights', { ...d.weights, [k]: +e.target.value / 100 })} className="accent-[var(--color-ember)]" />
            </Field>
          ))}
        </div>
      </Group>

      <Group title="In the feed" desc="When Frontrow offers comment ideas on LinkedIn and X.">
        <label className="flex items-center justify-between gap-6">
          <span>
            <span className="block text-[14px] font-medium">Suggest when I open a post</span>
            <span className="block text-[13px] text-ink-3">Opens drafts when you tap “… more”, click Comment, start typing a reply, or open a single post.</span>
          </span>
          <Toggle checked={d.autoSuggest} onChange={(v) => set('autoSuggest', v)} label="Suggest when I open a post" />
        </label>
        <label className="flex items-center justify-between gap-6">
          <span>
            <span className="block text-[14px] font-medium">Draft ahead</span>
            <span className="block text-[13px] text-ink-3">While you scroll, writes drafts for the best posts in the background so they're ready when you open them.</span>
          </span>
          <Toggle checked={d.prefetch} onChange={(v) => set('prefetch', v)} label="Draft ahead" />
        </label>
      </Group>

      <Group title="Memory" desc="How long raw signals are kept. Learned profiles are kept until you delete them.">
        <Field label={`Keep signals for ${d.retentionDays} days`}>
          <input type="range" min={14} max={365} step={7} value={d.retentionDays} onChange={(e) => set('retentionDays', +e.target.value)} className="accent-[var(--color-ember)]" />
        </Field>
      </Group>

      <div className="sticky bottom-4 flex justify-end">
        {dirty && <Button variant="ember" busy={saving} onClick={onSave} className="shadow-[0_12px_32px_-12px_rgba(0,0,0,.4)]">Save changes</Button>}
      </div>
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
