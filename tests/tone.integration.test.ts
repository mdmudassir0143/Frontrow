// Live: jokes and sarcasm. OLLAMA_IT=1 npx vitest run tests/tone.integration.test.ts
import { describe, it, expect } from 'vitest';

const run = import.meta.env.OLLAMA_IT ?? (globalThis as any).process?.env?.OLLAMA_IT;
const P = (id: string, platform: 'x' | 'linkedin', author: string, text: string) =>
  ({ id, platform, url: '', author, authorHandle: author.toLowerCase(), authorHeadline: '', text, postedAt: null, metrics: { likes: 0, comments: 0, reposts: 0 } });

describe.runIf(run)('tone-aware drafts (live, full path)', () => {
  it('plays along with jokes and sarcasm, stays straight on serious posts', async () => {
    const { saveSettings } = await import('@/lib/settings');
    const { suggestComments } = await import('@/lib/engine');
    await saveSettings({ name: 'Sam', commentModel: 'fast', niche: 'creator payouts, k512, Zephyr, community building' });
    const posts = [
      P('li:cf', 'linkedin', 'Lee Park', 'Me: I am a senior engineer\nInterviewer: Ohh nice, I am a staff engineer'),
      P('x:dana', 'x', 'Dana', "Just put “Turbo” in your app's name and watch the downloads explode."),
      P('li:hire', 'linkedin', 'Sara Kim', 'We reviewed 2,000 portfolios last quarter. The ones that got interviews all explained decisions, not just screens.'),
      P('x:short', 'x', 'Dev', 'My code works and I have no idea why. Shipping it.'),
    ];
    for (const p of posts) {
      const t = Date.now();
      const r = await suggestComments(p.id, { post: p as any, regenerate: true });
      console.log(`\n[${r.tone}] ${p.author}: ${p.text.replace(/\n/g, ' / ').slice(0, 70)}  (${Date.now() - t}ms)`);
      for (const d of r.drafts) console.log(`   ${d.angle.padEnd(13)} ${d.text}`);
    }
  }, 300_000);
});

describe.runIf(run)('polish (live, full path)', () => {
  it('gives Clear + Engaging + Light touch, keeps meaning, matches tone', async () => {
    const { saveSettings } = await import('@/lib/settings');
    const { rewriteComment } = await import('@/lib/engine');
    await saveSettings({ name: 'Sam', commentModel: 'fast', niche: 'creator payouts, k512, Zephyr, community building', factCheck: true });
    const talk = P('li:talk', 'linkedin', 'Priya Nair', 'Excited to share I will be speaking at Zephyr Summit 2026 in Porto next week about building agent payments with k512. Come say hi if you are around!');
    const cf = P('li:cf2', 'linkedin', 'Lee Park', 'Me: I am a senior engineer\nInterviewer: Ohh nice, I am a staff engineer');
    const kit = P('x:kit2', 'x', 'Kit', "Representing @Nimbus_HQ at BuildCon in Pune showed how fast the ecosystem is growing.");
    const cases: [any, string][] = [
      [talk, 'will it be live online'],
      [talk, 'i dont agree small teams cant afford building this'],
      [cf, 'lol the interviewer flexing'],
      [kit, 'IT WAs nice meeting you there'],
    ];
    for (const [p, rough] of cases) {
      const t = Date.now();
      const r = await rewriteComment({ text: rough, action: 'Polish', post: p, platform: p.platform });
      console.log(`\n"${rough}"  on ${p.author}  (${Date.now() - t}ms)${r.check ? `  check=${r.check.verdict}` : ''}`);
      for (const o of r.options ?? []) console.log(`   ${o.angle.padEnd(11)} ${o.text}`);
      expect(r.options?.length).toBeGreaterThanOrEqual(2);
    }
  }, 300_000);
});
