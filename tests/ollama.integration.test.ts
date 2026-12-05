// Runs only with OLLAMA_IT=1 — talks to the real local Ollama.
import { describe, it, expect } from 'vitest';
import { completeJSON, embed, aiStatus, partialItems, warmUp } from '@/lib/ai';
import { humanizeComment } from '@/lib/text';
import { commentPrompt, customPostPrompt, ideasPrompt } from '@/lib/prompts';
import { DEFAULT_SETTINGS } from '@/lib/settings';

const s = { ...DEFAULT_SETTINGS, niche: 'AI agents, startups, frontend engineering', audience: 'founders', goals: 'get clients' };

describe.runIf(import.meta.env.OLLAMA_IT ?? (globalThis as any).process?.env?.OLLAMA_IT)('ollama (live)', () => {
  it('reports status', async () => {
    const st = await aiStatus(s);
    console.log('status', st.chatModel, st.embedModel);
    expect(st.ok).toBe(true);
  });
  it('drafts 3 comments as JSON', async () => {
    const t = Date.now();
    const { data, model } = await completeJSON(s, commentPrompt({ settings: s, post: {
      platform: 'linkedin', author: 'Jane Doe', authorHeadline: 'Founder at Acme',
      text: 'Hot take: most AI agent startups will die because they never built evals. Demos are easy; reliability is the product.',
    } }));
    console.log(model, `${Date.now() - t}ms`, JSON.stringify(data, null, 2));
    expect(data.drafts.length).toBeGreaterThanOrEqual(2);
  }, 180_000);
  it('writes post ideas as JSON', async () => {
    const t = Date.now();
    const { data } = await completeJSON(s, ideasPrompt({ settings: s, trends: [{ title: 'OpenAI ships agent SDK update', source: 'Hacker News', url: '', meta: '' }], feedTopics: ['evals', 'ai agents'] }));
    console.log(`${Date.now() - t}ms`, JSON.stringify(data, null, 2).slice(0, 1500));
    expect(data.ideas.length).toBeGreaterThanOrEqual(1);
  }, 240_000);
  it('writes a custom post from a topic + details', async () => {
    const t = Date.now();
    const { data, model } = await completeJSON(s, customPostPrompt({
      settings: s, platform: 'linkedin', style: 'Auto', length: 'Medium',
      topic: 'Why I moved our agent payments to k512',
      details: 'We were paying for 3 APIs with monthly keys. Switched to k512 pay-per-call last week. Cost went down about 40%. Setup took 2 days.',
    }));
    console.log(model, `${Date.now() - t}ms`, JSON.stringify(data, null, 2));
    expect(data.posts.length).toBeGreaterThanOrEqual(2);
  }, 240_000);
  it('streams comment drafts that read the existing comments', async () => {
    const t0 = Date.now();
    const warmed = await warmUp(s, 'fast');
    const tWarm = Date.now() - t0;
    let first = 0, updates = 0;
    const t = Date.now();
    const { data, model } = await completeJSON(s, {
      ...commentPrompt({ settings: s, post: {
        platform: 'linkedin', author: 'Jane Doe', authorHeadline: 'Founder at Acme',
        text: 'Hot take: most AI agent startups will die because they never built evals. Demos are easy; reliability is the product.',
        comments: [
          { author: 'Sam', text: 'Totally agree, evals are everything. Without them you are flying blind.', likes: 40 },
          { author: 'Ria', text: 'Evals are table stakes but distribution kills more startups than reliability.', likes: 22 },
        ],
      }, humanExamples: [{ text: 'we learned this the hard way. our demo worked 10/10, prod worked maybe 6/10. the gap was all edge cases nobody had written down', likes: 31 }] }),
      purpose: 'fast',
      onText: (so) => { if (!first && partialItems(so).length) first = Date.now() - t; updates++; },
    });
    console.log({ model, warmed, warmMs: tWarm, firstWordsMs: first, totalMs: Date.now() - t, updates });
    for (const d of data.drafts) console.log(`[${d.angle}] ${humanizeComment(d.text)}`);
    expect(first).toBeGreaterThan(0);
    expect(data.drafts.length).toBeGreaterThanOrEqual(3);
  }, 240_000);
  it.each([['llama3.2:latest'], ['qwen3.5:9b']])('replies naturally to a casual post (%s)', async (m) => {
    const me = { ...s, niche: 'creator payouts, k512, Zephyr, community building', name: 'Sam', commentModel: m };
    const post = { platform: 'x' as const, author: 'ChainFan', authorHeadline: '', text: 'My X Timeline is Full of $Zephyr .\nWhat about yours ?' };
    const t = Date.now();
    const { data, model } = await completeJSON(me, { ...commentPrompt({ settings: me, post }), purpose: 'fast' });
    console.log(model, `${Date.now() - t}ms`);
    for (const d of data.drafts) console.log(`  [${d.angle}] ${humanizeComment(d.text)}   <<RAW ${JSON.stringify(d.text)}>>`);
    expect(data.drafts.length).toBeGreaterThanOrEqual(4);
  }, 300_000);
  it('embeds locally', async () => {
    const v = await embed(s, ['hello world']);
    expect(v?.[0].length).toBeGreaterThan(100);
  }, 60_000);
});

describe.runIf(import.meta.env.OLLAMA_IT ?? (globalThis as any).process?.env?.OLLAMA_IT)('tone (live)', () => {
  it('plays along with sarcasm', async () => {
    const me = { ...s, niche: 'creator payouts, k512, Zephyr, community building', name: 'Sam', commentModel: 'llama3.2:latest' };
    const post = { platform: 'x' as const, author: 'Dana', authorHeadline: '', text: "Just put “Turbo” in your app's name and watch the downloads explode." };
    for (let i = 0; i < 3; i++) {
      const { data } = await completeJSON(me, { ...commentPrompt({ settings: me, post, mode: 'quick' }), purpose: 'fast' });
      for (const d of data.drafts || []) console.log(`  [${d.angle}] ${humanizeComment(String(d.text ?? ''))}`);
    }
  }, 120_000);
});
