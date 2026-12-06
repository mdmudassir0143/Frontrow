// Do we get the full set of drafts? Run: OLLAMA_IT=1 npx vitest run tests/drafts.integration.test.ts
import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { appendFileSync, writeFileSync } from 'node:fs';
import { suggestComments } from '@/lib/engine';
import { saveSettings } from '@/lib/settings';
import { warmUp } from '@/lib/ai';
import { DEFAULT_SETTINGS } from '@/lib/settings';

const LOG = (globalThis as any).process.env.DRAFT_LOG || '/dev/null';
const me = { name: 'Sam', commentModel: 'llama3.2:latest', niche: 'AI agents, developer tools, community building', audience: 'developers and founders', goals: 'grow as a builder', tone: 'Warm, direct, practical', onboarded: true };
const ALL = [
  { platform: 'x' as const, author: 'ChainFan', authorHandle: 'chainfan', authorHeadline: '', text: 'My X Timeline is Full of $Zephyr .\nWhat about yours ?' },
  { platform: 'linkedin' as const, author: 'Jane Doe', authorHandle: 'jane', authorHeadline: 'Founder at Acme AI', text: 'Hot take: most AI agent startups will die because they never built evals. Demos are easy; reliability is the product. Here is what we learned shipping agents to 40 enterprise customers.' },
  { platform: 'linkedin' as const, author: 'Ravi K.', authorHandle: 'ravi', authorHeadline: 'CEO', text: 'A cab driver gave back my spare change yesterday. We got talking, and he asked how small apps pay for hosting.' },
  { platform: 'x' as const, author: 'Kit', authorHandle: 'kit', authorHeadline: '', text: 'gm. shipping day. coffee number 4 and the build is still red' },
  { platform: 'linkedin' as const, author: 'Lee Park', authorHandle: 'lee', authorHeadline: 'Hiring manager', text: 'We are hiring 3 backend engineers in Bangalore. Go, Postgres, Kafka. Remote friendly. DM me or apply via the link in comments.' },
  { platform: 'x' as const, author: 'Dana', authorHandle: 'dana', authorHeadline: '', text: 'Unpopular opinion: TypeScript enums were a mistake. Use union types.' },
];

const posts = (globalThis as any).process.env.ONLY ? ALL.filter((p) => p.author === (globalThis as any).process.env.ONLY) : ALL;

describe.runIf((globalThis as any).process?.env?.OLLAMA_IT)('full draft set', () => {
  it('returns 2 drafts for quick mode', async () => {
    writeFileSync(LOG, '');
    await saveSettings(me as any);
    await warmUp({ ...DEFAULT_SETTINGS, ...me } as any, 'fast');
    const counts: number[] = [];
    for (let run = 0; run < 3; run++) for (const [i, p] of posts.entries()) {
      const t = Date.now();
      const post = { ...p, id: `${p.platform}:${run}-${i}`, url: 'https://example.com', postedAt: null, metrics: { likes: 0, comments: 0, reposts: 0 } };
      const r = await suggestComments(post.id, { post: post as any, regenerate: true });
      counts.push(r.drafts.length);
      appendFileSync(LOG, `${p.author} run ${run}: ${r.drafts.length} drafts, ${Date.now() - t} ms\n${r.drafts.map((d) => `   [${d.angle}] ${d.text}`).join('\n')}\n`);
    }
    appendFileSync(LOG, `counts: ${counts.join(',')}\n`);
    expect(counts.filter((c) => c < 2).length).toBeLessThanOrEqual(1);
  }, 900_000);
});
