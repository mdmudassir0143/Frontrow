import { useEffect, useState, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';
import type { AIStatus } from '@/lib/ai';
import type { ProfileSuggestion, Settings } from '@/lib/types';
import { rescoreAll } from '@/lib/engine';
import { AIBanner } from './AIBanner';
import { Button, Field, SectionHead, inputCls, useToast, cx, Code, Toggle } from './ui';
import { useTheme } from '@/lib/theme';
import { useKV } from './hooks';
import { send } from '@/lib/messages';

const TIP_LABEL: Record<string, string> = { name: 'Name', niche: 'Niche', audience: 'Audience', goals: 'Goal', tone: 'Tone', linkedinUrl: 'LinkedIn profile', xHandle: 'X handle' };

export function SettingsView({ settings, save, status, refreshStatus }: {
  settings: Settings; save: (p: Partial<Settings>) => Promise<Settings>; status: AIStatus | null; refreshStatus: () => void;
}) {
  const [d, setD] = useState(settings);
  const [saving, setSaving] = useState(false);
  const [, themePref, , setThemePref] = useTheme(settings.theme);
  const detectedX = useKV<string>('detectedXHandle', '');
  const lastBackup = useKV<number>('lastBackup', 0);
  const sugg = useKV<ProfileSuggestion | null>('profileSuggestion', null);
  const profileTips = sugg
    ? (['name', 'niche', 'audience', 'goals', 'tone', 'linkedinUrl', 'xHandle'] as const)
      .filter((k) => sugg[k] && String(d[k] ?? '').trim().toLowerCase() !== String(sugg[k]).toLowerCase())
      .map((k) => [k, sugg[k]!] as const)
    : [];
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
      // Theme saves on its own when you pick it; don't overwrite it with this form's copy.
      const { theme: _theme, ...rest } = d;
      await save(rest);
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

      {profileTips.length > 0 && (
        <Group title={`Suggested from your ${sugg!.platform === 'x' ? 'X' : 'LinkedIn'} profile`} desc="Frontrow filled the empty fields already. These differ from what you wrote, so they're only suggestions.">
          <ul className="grid gap-2">
            {profileTips.map(([k, v]) => (
              <li key={k} className="flex items-center justify-between gap-4 rounded-xl border border-rule bg-surface px-4 py-3">
                <span className="min-w-0 text-[13.5px]"><span className="text-ink-3">{TIP_LABEL[k]}:</span> {v}</span>
                <Button onClick={() => set(k, v as any)}>Use</Button>
              </li>
            ))}
          </ul>
          <p className="text-[12.5px] text-ink-3">Click Use, then Save changes.</p>
        </Group>
      )}

      <Group title="About you" desc="Used in every prompt so drafts sound like you and target the right people.">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Name"><input className={inputCls} value={d.name} onChange={(e) => set('name', e.target.value)} /></Field>
          <Field label="Languages you post in"><input className={inputCls} value={d.languages} onChange={(e) => set('languages', e.target.value)} /></Field>
          <Field label="LinkedIn profile URL" hint="So Frontrow can recognise your own posts."><input className={inputCls} value={d.linkedinUrl} onChange={(e) => set('linkedinUrl', e.target.value)} placeholder="https://www.linkedin.com/in/you" /></Field>
          <Field
            label="X handle"
            hint={detectedX && detectedX.toLowerCase() !== d.xHandle.replace(/^@/, '').toLowerCase()
              ? <>Signed in on X as <b>@{detectedX}</b>. <button type="button" className="font-medium text-ember underline underline-offset-2" onClick={() => set('xHandle', `@${detectedX}`)}>Use it</button>, then Save.</>
              : 'So Frontrow can recognise your own posts.'}
          >
            <input className={inputCls} value={d.xHandle} onChange={(e) => set('xHandle', e.target.value)} placeholder="@you" />
          </Field>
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
            <Field label="Comments, rewrites & Polish model" hint="Fast by default: replies in seconds and light on memory. The posts model writes better but takes ~30 s on 16 GB.">
              <select className={inputCls} value={!d.commentModel ? 'fast' : d.commentModel} onChange={(e) => set('commentModel', e.target.value)}>
                <option value="fast">Fast{status?.fastModel ? ` (${status.fastModel})` : ' (llama3.2)'}</option>
                <option value="same">Same as posts: best quality{status?.chatModel ? ` (${status.chatModel})` : ''}, slower</option>
                {status?.models?.filter((m) => !/embed/i.test(m)).map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </Field>
            <Field label="Keep the model loaded" hint="5 min frees about 6 GB of memory sooner. 30 min avoids a ~10 s reload after a break.">
              <select className={inputCls} value={d.keepModelLoaded} onChange={(e) => set('keepModelLoaded', e.target.value as Settings['keepModelLoaded'])}>
                <option value="5m">5 minutes after last use (lighter)</option>
                <option value="30m">30 minutes after last use (fewer reloads)</option>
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
        <div className="grid gap-4 sm:grid-cols-3">
          {(Object.keys(d.weights) as (keyof Settings['weights'])[]).map((k) => (
            <Field key={k} label={`${{ topic: 'Topic match', recency: 'Freshness', velocity: 'Rising', crowd: 'Few comments', author: 'Known author', people: 'People you want to meet' }[k]} · ${Math.round(d.weights[k] * 100)}`}>
              <input type="range" min={0} max={60} value={Math.round(d.weights[k] * 100)} onChange={(e) => set('weights', { ...d.weights, [k]: +e.target.value / 100 })} className="accent-[var(--color-ember)]" />
            </Field>
          ))}
        </div>
      </Group>

      <Group title="Goals and reminders" desc="Small daily targets keep you visible. The streak counts days in a row you hit the comment goal.">
        {([['LinkedIn', 'dailyCommentGoal', 'weeklyPostGoal'], ['X', 'xDailyCommentGoal', 'xWeeklyPostGoal']] as const).map(([name, c, p]) => (
          <div key={name} className="grid gap-5 sm:grid-cols-2">
            <Field label={`${name}: comments per day: ${d[c]}`}>
              <input type="range" min={1} max={30} value={d[c]} onChange={(e) => set(c, +e.target.value)} className="accent-[var(--color-ember)]" />
            </Field>
            <Field label={`${name}: posts per week: ${d[p]}`}>
              <input type="range" min={1} max={21} value={d[p]} onChange={(e) => set(p, +e.target.value)} className="accent-[var(--color-ember)]" />
            </Field>
          </div>
        ))}
        <label className="flex items-center justify-between gap-6">
          <span>
            <span className="block text-[14px] font-medium">Best-time reminders</span>
            <span className="block text-[13px] text-ink-3">A notification when your best posting window starts, with one of today's ideas. At most once a day per network, and only if you haven't posted there yet. Starts once Frontrow has learned your best times (about 20 posts seen).</span>
          </span>
          <Toggle checked={d.reminders} onChange={(v) => set('reminders', v)} label="Best-time reminders" />
        </label>
      </Group>

      <Group title="Appearance" desc="Light or dark, for the dashboard, popup and the panel on LinkedIn and X.">
        <div className="inline-flex rounded-[10px] border border-rule bg-surface p-0.5" role="radiogroup" aria-label="Theme">
          {([['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']] as const).map(([v, label]) => (
            <button
              key={v}
              role="radio"
              aria-checked={themePref === v}
              onClick={() => setThemePref(v)}
              className={cx('h-8 rounded-[8px] px-3.5 text-[12.5px] font-medium transition-colors', themePref === v ? 'bg-ink text-paper' : 'text-ink-2 hover:text-ink')}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="text-[12.5px] text-ink-3">Auto follows your Mac here, and LinkedIn's or X's own theme in the feed.</p>
      </Group>

      <Group title="In the feed" desc="When Frontrow offers comment ideas on LinkedIn and X.">
        <div className="grid gap-3">
          <span>
            <span className="block text-[14px] font-medium">When I engage with a post</span>
            <span className="block text-[13px] text-ink-3">Tapping “… more”, clicking Comment, or typing a reply.</span>
          </span>
          <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="When I engage with a post">
            {([
              ['quiet', 'Quiet', 'Writes replies in the background. The post shows “2 replies ready” and a small bar appears by the comment box.'],
              ['panel', 'Open panel', 'Opens the drafts panel right away.'],
              ['off', 'Off', 'Only when you click a score badge.'],
            ] as const).map(([v, label, hint]) => (
              <button
                key={v}
                role="radio"
                aria-checked={d.suggestMode === v}
                onClick={() => set('suggestMode', v)}
                className={cx('rounded-xl border p-3 text-left transition-colors', d.suggestMode === v ? 'border-ink bg-surface' : 'border-rule hover:border-ink-3')}
              >
                <span className="flex items-center gap-2 text-[13.5px] font-medium">
                  <span className={cx('size-3 rounded-full border-2', d.suggestMode === v ? 'border-ember bg-ember' : 'border-rule')} />{label}
                </span>
                <span className="mt-1 block text-[12px] leading-snug text-ink-3">{hint}</span>
              </button>
            ))}
          </div>
        </div>
        <label className="flex items-center justify-between gap-6">
          <span>
            <span className="block text-[14px] font-medium">Draft ahead</span>
            <span className="block text-[13px] text-ink-3">When you've stopped scrolling for 20 seconds, writes drafts for the top posts (score 75+), at most 2 every 10 minutes. Off by default: it shares your Mac's graphics chip with Chrome.</span>
          </span>
          <Toggle checked={d.draftAhead} onChange={(v) => set('draftAhead', v)} label="Draft ahead" />
        </label>
        <label className="flex items-center justify-between gap-6">
          <span>
            <span className="block text-[14px] font-medium">Fact-check my replies</span>
            <span className="block text-[13px] text-ink-3">When you polish a reply that states a fact, Frontrow looks it up on Wikipedia and Hacker News first. Only search keywords from your reply are sent.</span>
          </span>
          <Toggle checked={d.factCheck} onChange={(v) => set('factCheck', v)} label="Fact-check my replies" />
        </label>
      </Group>

      <Group title="Memory" desc="How long raw signals are kept. Learned profiles are kept until you delete them.">
        <Field label={`Keep signals for ${d.retentionDays} days`}>
          <input type="range" min={14} max={365} step={7} value={d.retentionDays} onChange={(e) => set('retentionDays', +e.target.value)} className="accent-[var(--color-ember)]" />
        </Field>
        <label className="flex items-center justify-between gap-6">
          <span>
            <span className="block text-[14px] font-medium">Weekly backup</span>
            <span className="block text-[13px] text-ink-3">
              Saves your voice, people and history (never API keys) to Downloads/Frontrow backups, so a Chrome reset doesn't wipe what Frontrow learned.
              {lastBackup ? ` Last backup: ${new Date(lastBackup).toLocaleDateString()}.` : ''}
            </span>
          </span>
          <Toggle checked={d.weeklyBackup} onChange={(v) => set('weeklyBackup', v)} label="Weekly backup" />
        </label>
        <div>
          <Button onClick={async () => {
            try { const r = await send({ type: 'backup:now' }); toast(`Saved to Downloads/${r.file}`); } catch (e: any) { toast(e.message); }
          }}>Back up now</Button>
        </div>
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
