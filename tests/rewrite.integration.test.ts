// Live: rewrite buttons and Polish. OLLAMA_IT=1 npx vitest run tests/rewrite.integration.test.ts
import { describe, it, expect } from 'vitest';
import { completeJSON, warmUp } from '@/lib/ai';
import { rewritePrompt, REWRITES, type RewriteAction } from '@/lib/prompts';
import { humanizeComment, scrubCliches } from '@/lib/text';
import { DEFAULT_SETTINGS } from '@/lib/settings';

const me = { ...DEFAULT_SETTINGS, name: 'Sam', commentModel: 'llama3.2:latest', niche: 'creator payouts, k512, Zephyr, community building' };
const post = { platform: 'x' as const, author: 'ChainFan', text: 'My X Timeline is Full of $Zephyr .\nWhat about yours ?' };
const draft = 'Same here, my timeline has been full of Zephyr lately. Feels like the ecosystem is really picking up.';

describe.runIf(import.meta.env.OLLAMA_IT ?? (globalThis as any).process?.env?.OLLAMA_IT)('rewrite (live)', () => {
  it('each rewrite button', async () => {
    await warmUp(me, 'fast');
    for (const action of ((globalThis as any).process?.env?.ONLY?.split(',') ?? [...REWRITES]) as RewriteAction[]) {
      const t = Date.now();
      const { data } = await completeJSON(me, { ...rewritePrompt({ settings: me, text: draft, action, post }), purpose: 'fast' });
      console.log(`${action.padEnd(9)} ${String(Date.now() - t).padStart(5)}ms  ${humanizeComment(String(data.drafts?.[0]?.text ?? ''))}`);
      expect(String(data.drafts?.[0]?.text ?? '').length).toBeGreaterThan(5);
    }
  }, 300_000);
  it('polishes the person\'s own rough reply', async () => {
    const own = 'ya mine also full of algo these days lol, lot of things happening in ecosystem specially agent payment stuff';
    const t = Date.now();
    const { data } = await completeJSON(me, { ...rewritePrompt({ settings: me, text: own, action: 'Polish', post }), purpose: 'fast' });
    console.log(`Polish    ${Date.now() - t}ms\n  in:  ${own}\n  out: ${scrubCliches(String(data.drafts?.[0]?.text ?? ''))}`);
  }, 120_000);
});

describe.runIf(import.meta.env.OLLAMA_IT ?? (globalThis as any).process?.env?.OLLAMA_IT)('rewriteComment (live, full path)', () => {
  it('Question appends; Expert keeps only real names', async () => {
    const { saveSettings } = await import('@/lib/settings');
    const { rewriteComment } = await import('@/lib/engine');
    await saveSettings({ name: 'Sam', commentModel: 'llama3.2:latest', niche: 'creator payouts, k512, Zephyr, community building' });
    const p = { id: 'x:1', platform: 'x' as const, url: '', author: 'ChainFan', authorHandle: 'sir', authorHeadline: '', text: post.text, postedAt: null, metrics: { likes: 0, comments: 0, reposts: 0 } };
    for (const action of ['Question', 'Expert', 'Expert'] as const) {
      const r = await rewriteComment({ text: draft, action, post: p, platform: 'x' });
      console.log(`${action}: ${r.text}`);
      if (action === 'Question') expect(r.text.startsWith(draft)).toBe(true);
    }
  }, 200_000);
});

describe.runIf(import.meta.env.OLLAMA_IT ?? (globalThis as any).process?.env?.OLLAMA_IT)('shorter (live, full path)', () => {
  it('actually shortens and stays in the replier\'s voice', async () => {
    const { saveSettings } = await import('@/lib/settings');
    const { rewriteComment } = await import('@/lib/engine');
    await saveSettings({ name: 'Sam', commentModel: 'llama3.2:latest', niche: 'creator payouts, k512, Zephyr, community building' });
    const p = { id: 'li:9', platform: 'linkedin' as const, url: '', author: 'Rob', authorHandle: 'rob', authorHeadline: 'Founder, Coinhouse', text: 'We are launching Coinhouse, a mortgage-backed stablecoin on Zephyr, to make mortgage origination faster and cheaper.', postedAt: null, metrics: { likes: 0, comments: 0, reposts: 0 } };
    const d = 'Building a stablecoin on Zephyr could really help with mortgage origination efficiency, curious how you handle compliance across states.';
    for (let i = 0; i < 3; i++) {
      const r = await rewriteComment({ text: d, action: 'Shorter', post: p, platform: 'linkedin' });
      console.log(`Shorter ${r.text.length}/${d.length}: ${r.text}`);
      expect(r.text.length).toBeLessThan(d.length);
      expect(r.text).not.toMatch(/we'?re building|our (startup|product)/i);
    }
  }, 200_000);
});

describe.runIf(import.meta.env.OLLAMA_IT ?? (globalThis as any).process?.env?.OLLAMA_IT)('polish (live, full path)', () => {
  it('gives an Improved and a Light-touch version', async () => {
    const { saveSettings } = await import('@/lib/settings');
    const { rewriteComment } = await import('@/lib/engine');
    await saveSettings({ name: 'Sam', commentModel: 'llama3.2:latest', niche: 'creator payouts, k512, Zephyr, community building' });
    const p = { id: 'li:ev', platform: 'linkedin' as const, url: '', author: 'Priya Nair', authorHandle: 'priya', authorHeadline: 'DevRel at Zephyr Foundation', text: 'Excited to share I will be speaking at Zephyr Summit 2026 in Porto next week about building agent payments with k512. Come say hi if you are around!', postedAt: null, metrics: { likes: 0, comments: 0, reposts: 0 } };
    for (const rough of ['will it be live online', 'nice congrats', 'i dont agree small teams cant afford building this', 'how u handle refunds with k512']) {
      const t = Date.now();
      const r = await rewriteComment({ text: rough, action: 'Polish', post: p, platform: 'linkedin' });
      console.log(`\n"${rough}"  (${Date.now() - t}ms)`);
      for (const o of r.options ?? []) console.log(`   ${o.angle.padEnd(11)} ${o.text}`);
      expect(r.options?.[0]?.angle).toBe('Improved');
    }
  }, 300_000);
});

describe.runIf(import.meta.env.OLLAMA_IT ?? (globalThis as any).process?.env?.OLLAMA_IT)('fact-check (live, full path)', () => {
  it('checks the claim, then writes an accurate reply', async () => {
    const { saveSettings } = await import('@/lib/settings');
    const { rewriteComment } = await import('@/lib/engine');
    await saveSettings({ name: 'Sam', commentModel: 'llama3.2:latest', niche: 'creator payouts, k512, Zephyr, community building', factCheck: true });
    const p = { id: 'x:1000000000000000999', platform: 'x' as const, url: '', author: 'Dana', authorHandle: 'dana', authorHeadline: '', text: "Just put “Turbo” in your app's name and watch the downloads explode.", postedAt: null, metrics: { likes: 0, comments: 0, reposts: 0 } };
    for (const rough of ((globalThis as any).process?.env?.CLAIMS?.split('|') ?? ['zephyr is working on pq since 2022', 'zephyr launched its mainnet in 2010', 'zephyr has the best community'])) {
      const t = Date.now();
      const r = await rewriteComment({ text: rough, action: 'Polish', post: p, platform: 'x' });
      console.log(`\n"${rough}"  (${Date.now() - t}ms)`);
      console.log(`   check: ${r.check ? `${r.check.verdict} | ${r.check.note} | ${r.check.sources.length} sources` : 'not a factual claim'}`);
      for (const o of r.options ?? []) console.log(`   ${o.angle.padEnd(11)} ${o.text}`);
    }
  }, 300_000);
});

describe.runIf(import.meta.env.OLLAMA_IT ?? (globalThis as any).process?.env?.OLLAMA_IT)('best model (live, full path)', () => {
  it('polish a personal remark (no fact check) and draft replies with qwen', async () => {
    const { saveSettings } = await import('@/lib/settings');
    const { rewriteComment, suggestComments } = await import('@/lib/engine');
    await saveSettings({ name: 'Sam', commentModel: '', niche: 'creator payouts, k512, Zephyr, community building', factCheck: true });
    const p = { id: 'x:kit', platform: 'x' as const, url: '', author: 'Kit', authorHandle: 'kitbuilds', authorHeadline: '', text: "Representing @Nimbus_HQ at BuildCon in Pune showed how fast the ecosystem is growing. People kept talking about how quickly new apps launch there.", postedAt: null, metrics: { likes: 0, comments: 0, reposts: 0 } };
    let t = Date.now();
    const r = await rewriteComment({ text: 'IT WAs nice meeting you there', action: 'Polish', post: p, platform: 'x' });
    console.log(`POLISH ${Date.now() - t}ms  model=${r.model}  check=${r.check ? r.check.verdict : 'none'}`);
    for (const o of r.options ?? []) console.log(`   ${o.angle.padEnd(11)} ${o.text}`);
    expect(r.check).toBeUndefined();
    t = Date.now();
    const d = await suggestComments(p.id, { post: p, regenerate: true });
    console.log(`DRAFTS ${Date.now() - t}ms  model=${d.model}`);
    for (const x of d.drafts) console.log(`   [${x.angle}] ${x.text}`);
  }, 400_000);
});
