// Live: does the style card shrink the comment prompt and speed up the first reply?
// OLLAMA_IT=1 npx vitest run tests/stylecard.integration.test.ts
import { describe, it, expect } from 'vitest';

const run = import.meta.env.OLLAMA_IT ?? (globalThis as any).process?.env?.OLLAMA_IT;

async function promptTokens(system: string, prompt: string) {
  // Ask Ollama to read the prompt only (1 output token) and report how many tokens it was.
  const r = await fetch('http://localhost:11434/api/chat', { method: 'POST', body: JSON.stringify({
    model: 'llama3.2:latest', stream: false, keep_alive: '5m', options: { num_ctx: 4096, num_predict: 1 },
    messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
  }) }).then((x) => x.json());
  return r.prompt_eval_count as number;
}

describe.runIf(run)('style card (live)', () => {
  it('builds a short card and makes the comment prompt smaller and faster', async () => {
    const { saveSettings, getSettings } = await import('@/lib/settings');
    const { kvSet, kvGet } = await import('@/lib/db');
    const { addVoiceSamples, refreshStyleCard, getVoice, EMPTY_VOICE } = await import('@/lib/memory');
    const { commentPrompt } = await import('@/lib/prompts');
    const { completeJSON, partialItems } = await import('@/lib/ai');
    await saveSettings({ name: 'Sam', commentModel: 'fast', niche: 'creator payouts, k512, Zephyr, community building', audience: 'developers and founders building AI agents', goals: 'grow as a community builder', onboarded: true });
    await kvSet('voiceProfile', { ...EMPTY_VOICE, updatedAt: Date.now(),
      profile: 'Writes in short, direct sentences with a friendly, practical tone. Often opens with a concrete observation from building agent payment systems, then a takeaway. Avoids hype words, uses contractions, rarely uses emoji, never hashtags in comments. Likes ending with a short question to invite replies. Mentions k512 and Zephyr only when relevant.',
      rules: ['Keep comments under 2 sentences', 'No exclamation marks', 'Lead with a specific detail from the post', 'Avoid the word leverage'],
      userRules: ['Never say "game-changer"', 'Use lowercase "k512"'], autoRules: ['Avoid emoji.', 'Prefer questions over praise.'] });
    await kvSet('draftFeedback', { rewrites: { Shorter: 5, Warmer: 1 },
      liked: [{ angle: 'Short', text: 'Same here, the ecosystem feels busy lately.', t: 1 }, { angle: 'Question', text: 'How are you handling refunds with k512?', t: 2 }, { angle: 'Supportive', text: 'Evals first, then agents. Otherwise it is just a demo.', t: 3 }],
      disliked: [{ angle: 'Supportive', text: 'This is such an inspiring and insightful post, thank you for sharing your journey!', t: 4 }, { angle: 'Add', text: 'Leveraging synergies across the ecosystem unlocks tremendous value for stakeholders.', t: 5 }] });
    await addVoiceSamples([
      { platform: 'linkedin', kind: 'post', text: 'Shipped our first agent payment flow on k512 this week. The hard part was not the protocol, it was deciding what happens when an agent overspends.' },
      { platform: 'x', kind: 'comment', text: 'Evals first, then agents. Otherwise you are just demoing vibes.' },
      { platform: 'linkedin', kind: 'comment', text: 'Same lesson here: pay-per-call made our costs predictable, but retries need a budget.' },
    ]);
    const s = await getSettings();
    let t = Date.now();
    const card = await refreshStyleCard(s, { force: true });
    console.log(`\nSTYLE CARD (${Date.now() - t} ms, ${card?.split(/\s+/).length} words):\n  ${card}`);
    expect(card && card.split(/\s+/).length).toBeLessThanOrEqual(90);

    const post = { platform: 'linkedin' as const, author: 'Jane Doe', authorHeadline: 'Founder at Acme AI', text: 'Hot take: most AI agent startups will die because they never built evals. Demos are easy; reliability is the product.', comments: [] };
    const examples = [{ kind: 'post' as const, platform: 'linkedin' as const, text: 'Shipped our first agent payment flow on k512 this week. The hard part was not the protocol, it was deciding what happens when an agent overspends.' }, { kind: 'comment' as const, platform: 'x' as const, text: 'Evals first, then agents. Otherwise you are just demoing vibes.' }];
    const feedback = await kvGet<any>('draftFeedback', null);
    const v = await getVoice();
    const withoutCard = commentPrompt({ settings: s, voice: { profile: v.profile, rules: v.rules }, examples, post, feedback, mode: 'quick' });
    const withCard = commentPrompt({ settings: s, voice: { card: v.card }, examples, post, feedback, mode: 'quick' });
    const tokA = await promptTokens(withoutCard.system, withoutCard.prompt);
    const tokB = await promptTokens(withCard.system, withCard.prompt);
    console.log(`PROMPT TOKENS  without card: ${tokA}   with card: ${tokB}   (-${Math.round((1 - tokB / tokA) * 100)}%)`);
    for (const [label, p] of [['without card', withoutCard], ['with card', withCard]] as const) {
      // Different post text each time so Ollama can't reuse the previous prompt from cache.
      const fresh = { ...p, prompt: p.prompt.replace('Hot take', label === 'with card' ? 'Honest take' : 'Real talk') };
      let first = 0; t = Date.now();
      const { data } = await completeJSON(s, { ...fresh, purpose: 'fast', maxTokens: 260, onText: (so) => { if (!first && partialItems(so).some((d) => d.text.length > 15)) first = Date.now() - t; } });
      console.log(`${label.padEnd(13)} first words ${first} ms, total ${Date.now() - t} ms  | ${data.drafts?.[0]?.text}`);
    }
    expect(tokB).toBeLessThan(tokA);
  }, 300_000);
});
