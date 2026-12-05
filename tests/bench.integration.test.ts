// Speed benchmark against the real local Ollama. Run: OLLAMA_IT=1 npx vitest run tests/bench.integration.test.ts
import { describe, it } from 'vitest';
import { completeJSON, partialItems, warmUp } from '@/lib/ai';
import { commentPrompt } from '@/lib/prompts';
import { humanizeComment } from '@/lib/text';
import { DEFAULT_SETTINGS } from '@/lib/settings';

const me = {
  ...DEFAULT_SETTINGS, name: 'Sam', commentModel: (globalThis as any).process?.env?.BENCH_MODEL ?? 'llama3.2:latest',
  niche: 'creator payouts, k512, Zephyr, community building, AI agents',
  audience: 'developers and founders building with AI agents', goals: 'grow as a community builder', tone: 'Warm, direct, practical',
};
const examples = [
  { kind: 'post' as const, platform: 'linkedin' as const, text: 'Shipped our first agent to production this week. The hardest part was not the model, it was deciding what "done" means for a task that can fail in a hundred quiet ways.' },
  { kind: 'comment' as const, platform: 'x' as const, text: 'Evals first, then agents. Otherwise you are just demoing vibes.' },
];
const posts = [
  { platform: 'x' as const, author: 'ChainFan', authorHeadline: '', text: 'My X Timeline is Full of $Zephyr .\nWhat about yours ?' },
  { platform: 'linkedin' as const, author: 'Jane Doe', authorHeadline: 'Founder at Acme AI', text: 'Hot take: most AI agent startups will die because they never built evals. Demos are easy; reliability is the product. Here is what we learned shipping agents to 40 enterprise customers.' },
  { platform: 'linkedin' as const, author: 'Ravi K.', authorHeadline: 'CEO @ Example Labs', text: 'A cab driver gave back my spare change yesterday. We got talking, and he asked how small apps pay for hosting.' },
];

export async function bench(label: string, build: (p: typeof posts[number]) => { system: string; prompt: string }, extra: Record<string, unknown> = {}) {
  await warmUp(me, (extra.purpose as any) || 'fast');
  const rows = [];
  for (const post of posts) {
    let first = 0;
    const t = Date.now();
    const { data } = await completeJSON(me, { ...build(post), purpose: 'fast', maxTokens: 260, ...extra, onText: (so) => { if (!first && partialItems(so).some((d) => d.text.length > 20)) first = Date.now() - t; } });
    rows.push({ post: post.author, firstMs: first, totalMs: Date.now() - t, drafts: data.drafts?.length });
    for (const d of data.drafts || []) console.log(`   ${post.author} [${d.angle}] ${humanizeComment(String(d.text))}`);
  }
  console.log(label); console.table(rows);
}

describe.runIf(import.meta.env.OLLAMA_IT ?? (globalThis as any).process?.env?.OLLAMA_IT)('bench', () => {
  it('comment drafts', async () => {
    await bench(`QUICK ${me.commentModel || 'best model'}`, (post) => commentPrompt({ settings: me, examples, post, mode: 'quick' }));
    if ((globalThis as any).process?.env?.BENCH_QWEN) await bench('QUICK qwen3.5:9b (draft-ahead, background)', (post) => commentPrompt({ settings: me, examples, post, mode: 'quick' }), { purpose: 'quality' });
  }, 600_000);
});
