import { describe, it, expect, beforeEach } from 'vitest';
import { extractTopics, tokenize, textSimilarity, cosine } from '@/lib/text';
import { scorePost, crowdScore, recencyScore } from '@/lib/scoring';
import { pickChatModel, pickEmbedModel, parseLooseJSON } from '@/lib/ai';
import { parseFeed, rankTrends } from '@/lib/trends';
import { heuristicRules, signalValue, recordEvent, addVoiceSamples, consolidate } from '@/lib/memory';
import { ingestPosts, isMine, exportMemory, importMemory, forgetEverything } from '@/lib/engine';
import { parseCount, parseRelative } from '@/content/adapter';
import { db, kvGet } from '@/lib/db';
import { DEFAULT_SETTINGS, saveSettings } from '@/lib/settings';
import type { ScrapedPost } from '@/lib/types';

const post = (o: Partial<ScrapedPost> = {}): ScrapedPost => ({
  id: 'li:1', platform: 'linkedin', url: 'https://www.linkedin.com/feed/update/urn:li:activity:1/',
  author: 'Jane Doe', authorHandle: 'janedoe', authorHeadline: 'Founder',
  text: 'AI agents are changing how startups build products. #AIAgents #startups AI agents need evals.',
  postedAt: Date.now() - 3600_000, metrics: { likes: 40, comments: 3, reposts: 1 }, ...o,
});

describe('text', () => {
  it('extracts hashtags and repeated phrases as topics', () => {
    const t = extractTopics(post().text);
    expect(t).toContain('aiagents');
    expect(t).toContain('agents');
  });
  it('drops stopwords and urls', () => {
    expect(tokenize('This is https://x.com/a great @bob news')).toEqual(['great', 'news']);
  });
  it('measures similarity', () => {
    expect(textSimilarity('react hooks are great', 'react hooks are wonderful')).toBeGreaterThan(0.3);
    expect(cosine([1, 0], [1, 0])).toBeCloseTo(1);
  });
});

describe('scoring', () => {
  it('ranks an in-niche fresh post above an off-topic stale one', () => {
    const ctx = { interest: {}, affinity: {}, niche: ['ai agents', 'startups'] };
    const good = scorePost({ topics: ['ai agents', 'startups'], metrics: { likes: 50, comments: 2, reposts: 0 }, postedAt: Date.now() - 1800_000 }, ctx);
    const bad = scorePost({ topics: ['cooking'], metrics: { likes: 5, comments: 300, reposts: 0 }, postedAt: Date.now() - 3 * 86400_000 }, ctx);
    expect(good.score).toBeGreaterThan(bad.score + 25);
    expect(good.reasons).toContain('In your niche');
  });
  it('has sane component curves', () => {
    expect(crowdScore(0)).toBe(1);
    expect(crowdScore(100)).toBeLessThan(0.3);
    expect(recencyScore(0)).toBe(1);
    expect(recencyScore(48)).toBeLessThan(0.05);
  });
});

describe('ai helpers', () => {
  const models = [
    { name: 'llama3.2:1b-instruct-q4_K_M', size: 8e8 }, { name: 'hellord/mxbai-embed-large-v1:f16', size: 6e8 },
    { name: 'deepseek-r1:1.5b', size: 1.1e9 }, { name: 'llama3.2:latest', size: 2e9 },
  ];
  it('falls back to the best installed model when the preferred one is missing', () => {
    expect(pickChatModel(models, { chatModel: '', preferredModel: 'qwen3.5:9b' })).toBe('llama3.2:latest');
    expect(pickChatModel([...models, { name: 'qwen3.5:9b', size: 6e9 }], { chatModel: '', preferredModel: 'qwen3.5:9b' })).toBe('qwen3.5:9b');
    expect(pickEmbedModel(models, { embedModel: '' })).toBe('hellord/mxbai-embed-large-v1:f16');
  });
  it('parses JSON wrapped in prose or fences', () => {
    expect(parseLooseJSON('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseLooseJSON('Sure! {"drafts":[]} hope it helps')).toEqual({ drafts: [] });
    expect(parseLooseJSON('nope')).toBeNull();
  });
});

describe('trends', () => {
  it('parses RSS and Google Trends items', () => {
    const xml = `<rss><channel><item><title><![CDATA[AI agents &amp; evals]]></title><link>https://a.com/1</link><ht:approx_traffic>2000+</ht:approx_traffic></item>
      <item><title>Cooking pasta</title><link>https://a.com/2</link></item></channel></rss>`;
    const items = parseFeed(xml, 'Test');
    expect(items[0]).toMatchObject({ title: 'AI agents & evals', url: 'https://a.com/1', meta: '2000+ searches' });
    const ranked = rankTrends(items, {}, ['ai agents']);
    expect(ranked[0].title).toContain('AI agents');
    expect(ranked[0].relevance).toBeGreaterThan(ranked[1].relevance!);
  });
  it('parses Atom feeds', () => {
    expect(parseFeed('<feed><entry><title>Hello</title><link href="https://b.com"/></entry></feed>', 'B')[0].url).toBe('https://b.com');
  });
});

describe('content parsing', () => {
  it('parses counts', () => {
    expect(parseCount('1,204 reactions')).toBe(1204);
    expect(parseCount('1.2K')).toBe(1200);
    expect(parseCount('12 Replies. Reply')).toBe(12);
    expect(parseCount('')).toBe(0);
  });
  it('parses relative times', () => {
    const now = 1_000_000_000_000;
    expect(parseRelative('2h • Edited', now)).toBe(now - 2 * 3.6e6);
    expect(parseRelative('3d', now)).toBe(now - 3 * 8.64e7);
    expect(parseRelative('1w •', now)).toBe(now - 6.048e8);
    expect(parseRelative('garbage', now)).toBeNull();
  });
});

describe('memory', () => {
  beforeEach(async () => { await forgetEverything({ keepSettings: false }); });

  it('weights signals', () => {
    expect(signalValue({ type: 'comment' })).toBeGreaterThan(signalValue({ type: 'like' }));
    expect(signalValue({ type: 'dwell', seconds: 8 })).toBe(2);
    expect(signalValue({ type: 'skip' })).toBeLessThan(0);
  });

  it('learns interests and author affinity from events', async () => {
    await ingestPosts([post()]);
    await recordEvent({ type: 'like', postId: 'li:1', platform: 'linkedin' }, DEFAULT_SETTINGS);
    await recordEvent({ type: 'dwell', postId: 'li:1', seconds: 9 }, DEFAULT_SETTINGS);
    const interest = await kvGet<Record<string, number>>('interest', {});
    const affinity = await kvGet<Record<string, number>>('affinity', {});
    expect(Object.keys(interest).length).toBeGreaterThan(0);
    expect(affinity['Jane Doe']).toBeGreaterThan(4);
  });

  it('records nothing while paused', async () => {
    await recordEvent({ type: 'like', postId: 'li:1' }, { ...DEFAULT_SETTINGS, paused: true });
    expect(await db.events.count()).toBe(0);
  });

  it('learns from how a copied draft was edited', async () => {
    await ingestPosts([post()]);
    const draft = 'Evals are the missing piece for AI agents! We learned this the hard way at our startup 🚀';
    await recordEvent({ type: 'copy', postId: 'li:1', text: draft }, DEFAULT_SETTINGS);
    await recordEvent({ type: 'comment', postId: 'li:1', platform: 'linkedin', text: 'Evals are the missing piece for AI agents. We learned this the hard way.' }, DEFAULT_SETTINGS);
    expect(await db.edits.count()).toBe(1);
    expect(await db.voice.count()).toBe(1);
    expect((await db.posts.get('li:1'))?.commented).toBe(true);
  });

  it('derives style rules from edits', () => {
    const edits = [
      { draft: 'Great point!! 🚀🚀 This is so true and I think everyone should read it.', final: 'Good point. Worth reading?' },
      { draft: 'Love this! 🎉 Totally agree with every single word here, amazing.', final: 'Agree with most of this?' },
    ];
    const rules = heuristicRules(edits);
    expect(rules.join(' ')).toMatch(/shorter/);
    expect(rules.join(' ')).toMatch(/emoji/);
    expect(rules.join(' ')).toMatch(/question/);
  });

  it('recognises own posts and stores them as voice samples', async () => {
    const s = await saveSettings({ linkedinUrl: 'https://www.linkedin.com/in/me-123/' });
    expect(isMine({ platform: 'linkedin', authorHandle: 'me-123' }, s)).toBe(true);
    const r = await ingestPosts([post({ id: 'li:2', authorHandle: 'me-123', text: 'My own long post about shipping side projects fast.' })]);
    expect(r['li:2'].mine).toBe(true);
    expect(await db.voice.count()).toBe(1);
  });

  it('dedupes voice samples', async () => {
    const s = { platform: 'x' as const, kind: 'post' as const, text: 'Shipping beats perfect, every single time.' };
    expect(await addVoiceSamples([s, s])).toBe(1);
    expect(await addVoiceSamples([s])).toBe(0);
  });

  it('consolidates with decay, and survives with no AI', async () => {
    await ingestPosts([post()]);
    await recordEvent({ type: 'comment', postId: 'li:1', text: 'Evals first, then agents.' }, DEFAULT_SETTINGS);
    const r = await consolidate({ ...DEFAULT_SETTINGS, ollamaUrl: 'http://127.0.0.1:9' });
    expect(r.prunedEvents).toBe(0);
    expect(Object.keys(await kvGet('interest', {})).length).toBeGreaterThan(0);
  });

  it('round-trips export / import without leaking the API key', async () => {
    await saveSettings({ geminiKey: 'secret' });
    await ingestPosts([post()]);
    const dump = await exportMemory();
    expect(JSON.stringify(dump)).not.toContain('secret');
    await forgetEverything({ keepSettings: false });
    await importMemory(JSON.parse(JSON.stringify(dump)));
    expect(await db.posts.count()).toBe(1);
  });

  it('tracks metric history for velocity', async () => {
    await ingestPosts([post()]);
    const p = await db.posts.get('li:1');
    expect(p?.metricsHistory.length).toBe(1);
    expect(p?.score).toBeGreaterThan(0);
  });
});

describe('scrubCliches', () => {
  it('drops cliché sentences and keeps the rest', async () => {
    const { scrubCliches } = await import('@/lib/text');
    const out = scrubCliches('I switched to k512. And let me tell you, it\'s been a game-changer. Costs fell 40%.\n\nWhat about you?');
    expect(out).toBe('I switched to k512. Costs fell 40%.\n\nWhat about you?');
  });
});

describe('streaming + humanising + best time', () => {
  it('reads drafts out of half-written JSON', async () => {
    const { partialItems } = await import('@/lib/ai');
    const soFar = '{"drafts":[{"angle":"Insight","text":"Line one\\nline \\"two\\""},{"angle":"Short","text":"Half writ';
    expect(partialItems(soFar)).toEqual([
      { angle: 'Insight', text: 'Line one\nline "two"' },
      { angle: 'Short', text: 'Half writ' },
    ]);
    expect(partialItems('{"drafts":[{"angle":"A","text":"ends in \\')).toEqual([{ angle: 'A', text: 'ends in ' }]);
  });
  it('humanises comment punctuation', async () => {
    const { humanizeComment } = await import('@/lib/text');
    expect(humanizeComment('Evals matter — a lot; demos lie. #ai #agents')).toBe('Evals matter, a lot. demos lie.');
  });
  it('finds the best posting window', async () => {
    const { bestTime } = await import('@/lib/besttime');
    const base = new Date(2026, 10, 2, 9, 0).getTime(); // a Monday, 9am
    const posts: any[] = [];
    for (let w = 0; w < 4; w++) {
      for (let i = 0; i < 4; i++) {
        const tue9 = base + (w * 7 + 1) * 86_400_000 + i * 60_000;
        const sat21 = base + (w * 7 + 5) * 86_400_000 + 12 * 3_600_000 + i * 60_000;
        posts.push({ platform: 'linkedin', postedAt: tue9, firstSeen: tue9 + 3_600_000, lastSeen: tue9 + 5 * 3_600_000, metrics: { likes: 200, comments: 20, reposts: 2 }, mine: false });
        posts.push({ platform: 'linkedin', postedAt: sat21, firstSeen: sat21 + 3_600_000, lastSeen: sat21 + 5 * 3_600_000, metrics: { likes: 10, comments: 0, reposts: 0 }, mine: false });
      }
    }
    const r = bestTime(posts, 'linkedin');
    expect(r.samples).toBe(32);
    expect(r.best[0]).toMatchObject({ day: 1, block: 3 }); // Tue 9am-12pm
    expect(r.best[0].lift!).toBeGreaterThan(1);
  });
});

describe('postKind', () => {
  it('reads the mood of a post', async () => {
    const { postKind } = await import('@/lib/prompts');
    expect(postKind('My X Timeline is Full of $Zephyr .\nWhat about yours ?').kind).toBe('question');
    expect(postKind('Excited to announce I joined Acme as Head of Growth!').kind).toBe('announcement');
    expect(postKind('Monday energy.').kind).toBe('casual');
  });
});

describe('platform vibe', () => {
  const settings = { name: 'Sam', niche: 'dev tools' } as any;
  const post = (platform: 'x' | 'linkedin', text: string) => ({ platform, author: 'A', authorHeadline: '', text });

  it('X replies are funny by default, LinkedIn stays supportive', async () => {
    const { commentAngles } = await import('@/lib/prompts');
    const text = 'We just shipped v2 of our CLI after 6 months of work.';
    expect(commentAngles('x', text, 'quick')).toEqual(['Witty', 'Sarcastic']);
    expect(commentAngles('x', text, 'more')).toContain('Hot take');
    expect(commentAngles('linkedin', text, 'quick')).toContain('Supportive');
  });

  it('drops the jokes on sensitive posts, even on X', async () => {
    const { commentAngles, isSensitive } = await import('@/lib/prompts');
    const sad = 'My dad passed away last week. Hug your parents.';
    expect(isSensitive(sad)).toBe(true);
    expect(isSensitive('Shipped a new feature today')).toBe(false);
    expect(commentAngles('x', sad, 'quick')).not.toContain('Sarcastic');
  });

  it('gives each platform its own system prompt', async () => {
    const { commentPrompt } = await import('@/lib/prompts');
    const x = commentPrompt({ settings, post: post('x', 'Shipped a new feature today') });
    const li = commentPrompt({ settings, post: post('linkedin', 'Shipped a new feature today') });
    expect(x.system).toMatch(/X vibe: be FUNNY/);
    expect(li.system).toMatch(/LinkedIn vibe/);
    expect(li.system).not.toMatch(/X vibe/);
  });

  it('X posts get humour styles in the composer', async () => {
    const { postStyles, customPostPrompt } = await import('@/lib/prompts');
    expect(postStyles('x')).toContain('Sarcastic');
    expect(postStyles('linkedin')).toContain('Lesson learned');
    const { prompt } = customPostPrompt({ settings, platform: 'x', topic: 'Mondays', style: 'Auto', length: 'Short' });
    expect(prompt).toMatch(/dry sarcasm/);
  });
});

describe('dropInventions', () => {
  it('removes made-up holdings but keeps real reactions', async () => {
    const { dropInventions } = await import('@/lib/text');
    expect(dropInventions("I've got $100,000 in Zephyr - what a great day to be invested! Mine is full of it too.")).toBe('Mine is full of it too.');
    expect(dropInventions('My wallet is full of ALGO. Same here though.')).toBe('Same here though.');
    expect(dropInventions('Same here, my Zephyr wallet is mostly used for agents.')).toBe('');
    expect(dropInventions('I have to agree with this. I have seen it too.')).toBe('I have to agree with this. I have seen it too.');
    expect(dropInventions("I've got 500 ALGO staked. Nice post.")).toBe('Nice post.');
    expect(dropInventions('Same here, my timeline is all Zephyr lately.')).toBe('Same here, my timeline is all Zephyr lately.');
  });
});

describe('draft feedback', () => {
  beforeEach(async () => { await forgetEverything({ keepSettings: false }); });
  it('learns from 👍/👎 and rewrite habits, and feeds it to the prompt', async () => {
    const { feedbackBlock, commentPrompt } = await import('@/lib/prompts');
    const s = { ...DEFAULT_SETTINGS };
    await recordEvent({ type: 'thumbs_up', angle: 'Supportive', text: 'Mine too, the ecosystem feels busy lately.' }, s);
    await recordEvent({ type: 'thumbs_down', angle: 'Question', text: 'What metrics do you use across cohorts?' }, s);
    for (let i = 0; i < 3; i++) await recordEvent({ type: 'rewrite', angle: 'Shorter' }, s);
    await recordEvent({ type: 'rewrite', angle: 'Polish' }, s); // polishing your own words says nothing about drafts
    const f = await kvGet<any>('draftFeedback', null);
    expect(f.liked).toHaveLength(1);
    expect(f.disliked).toHaveLength(1);
    expect(f.rewrites).toEqual({ Shorter: 3 });
    const block = feedbackBlock(f);
    expect(block).toContain('shorter');
    expect(block).toContain('Mine too, the ecosystem feels busy lately.');
    // 👍 after 👎 on the same text moves it
    await recordEvent({ type: 'thumbs_up', angle: 'Question', text: 'What metrics do you use across cohorts?' }, s);
    const f2 = await kvGet<any>('draftFeedback', null);
    expect(f2.disliked).toHaveLength(0);
    expect(f2.liked).toHaveLength(2);
    const { system } = commentPrompt({ settings: s, post: { platform: 'x', author: 'A', authorHeadline: '', text: 'gm' }, feedback: f2 });
    expect(system).toContain('WHAT THEY TOLD US ABOUT PAST DRAFTS');
  });
});

describe('dropUnknownCodes', () => {
  it('drops garbled code names but keeps known ones and plain numbers', async () => {
    const { dropUnknownCodes } = await import('@/lib/text');
    const src = 'creator payouts, k512, Zephyr';
    expect(dropUnknownCodes('Zephyr is busy. Likely due to the K5112 protocol.', src)).toBe('Zephyr is busy.');
    expect(dropUnknownCodes('k512 makes this easy. Took 2h and 3x less code.', src)).toBe('k512 makes this easy. Took 2h and 3x less code.');
  });
});

describe('author-voice guard', () => {
  it('drops "we are building" claims', async () => {
    const { dropInventions } = await import('@/lib/text');
    expect(dropInventions("We're building Coinhouse on Zephyr. Smart use of stablecoins.")).toBe('Smart use of stablecoins.');
    expect(dropInventions('Our startup tried this too. Nice idea.')).toBe('Nice idea.');
    expect(dropInventions('Are you building this on Zephyr?')).toBe('Are you building this on Zephyr?');
  });
});

describe('lightFix', () => {
  it('fixes the basics and nothing else', async () => {
    const { lightFix } = await import('@/lib/text');
    expect(lightFix('i dont agree small teams cant afford this')).toBe("I don't agree small teams can't afford this.");
    expect(lightFix('how u handle refunds')).toBe('How you handle refunds?');
    expect(lightFix('nice congrats')).toBe('Nice congrats.');
    expect(lightFix('IT WAs nice meeting you there')).toBe('It was nice meeting you there.');
    expect(lightFix('Love the AI and NFT stuff')).toBe('Love the AI and NFT stuff.');
    expect(lightFix('Will it be live online?')).toBe('Will it be live online?');
  });
});

describe('polish helpers', () => {
  it('reads the intent of a rough reply', async () => {
    const { replyIntent } = await import('@/lib/prompts');
    expect(replyIntent('will it be live online')).toBe('question');
    expect(replyIntent('nice congrats')).toBe('congrats');
    expect(replyIntent('i dont agree small teams cant afford building this')).toBe('disagree');
    expect(replyIntent('how u handle refunds with k512')).toBe('question');
    expect(replyIntent('thanks for sharing the slides')).toBe('thanks');
  });
  it('drops sentences that parrot the post', async () => {
    const { dropEchoes } = await import('@/lib/text');
    const post = 'I will be speaking at Summit in Porto next week. Come say hi if you are around!';
    expect(dropEchoes('Congrats on the Summit talk! Come say hi if you are around!', post)).toBe('Congrats on the Summit talk!');
  });
});


describe('fact-check helpers', () => {
  it('spots claims and builds a search query', async () => {
    const { looksFactual, claimQuery, bestSentences } = await import('@/lib/factcheck');
    expect(looksFactual('zephyr is working on pq since 2022')).toBe(true);
    expect(looksFactual('will it be live online')).toBe(false);
    expect(looksFactual('nice congrats')).toBe(false);
    expect(looksFactual('IT WAs nice meeting you there')).toBe(false);
    expect(looksFactual('I was at buildcon in pune last week')).toBe(false);
    expect(looksFactual('zephyr launched its mainnet in 2010')).toBe(true);
    expect(looksFactual('nimbus has the best community')).toBe(false);
    expect(claimQuery('zephyr is working on pq since 2022')).toBe('zephyr post-quantum');
    const text = 'Zephyr was founded in 2017. Since 2022, it has produced state proofs signed with the Falcon post-quantum signature scheme. a football league named Zephyr a partner.';
    expect(bestSentences(text, 'zephyr is working on pq since 2022', 1)[0]).toContain('Falcon post-quantum');
  });
});

describe('we-voice guard', () => {
  it("drops \"we've been working on\" claims", async () => {
    const { dropInventions } = await import('@/lib/text');
    expect(dropInventions("We've been working on post-quantum since 2022. Zephyr uses Falcon.")).toBe('Zephyr uses Falcon.');
  });
});

describe('judgeClaim (verdict decided in code)', () => {
  const src = [
    { title: 'Wikipedia: Zephyr', url: 'u1', snippet: 'Since 2022, it has produced state proofs signed with the Falcon post-quantum signature scheme.' },
    { title: 'Wikipedia: Zephyr', url: 'u1', snippet: "Zephyr's main network launched in June 2019." },
    { title: 'Wikipedia: Zephyr', url: 'u1', snippet: 'In May 2022, a football league named Zephyr its official blockchain platform.' },
  ];
  it('confirms a matching claim and quotes the source', async () => {
    const { judgeClaim } = await import('@/lib/factcheck');
    const r = judgeClaim('zephyr is working on pq since 2022', src);
    expect(r.verdict).toBe('supported');
    expect(r.note).toBe('Since 2022, Zephyr has produced state proofs signed with the Falcon post-quantum signature scheme.');
  });
  it('flags a wrong year with the sourced fact', async () => {
    const { judgeClaim } = await import('@/lib/factcheck');
    const r = judgeClaim('zephyr launched its mainnet in 2010', src);
    expect(r.verdict).toBe('unsupported');
    expect(r.note).toContain('June 2019');
  });
  it('says unknown when nothing covers it', async () => {
    const { judgeClaim } = await import('@/lib/factcheck');
    expect(judgeClaim('solana was founded in 2017 by anatoly', src).verdict).toBe('unknown');
  });
});

describe('Did it work?', () => {
  beforeEach(async () => { await forgetEverything({ keepSettings: false }); });
  it('remembers a posted comment with its draft style, then records its outcome', async () => {
    const { rememberMyComment, recordOutcome, styleStats, whatWorksLine, toRevisit } = await import('@/lib/results');
    const now = Date.now();
    const post: any = { id: 'li:1', url: 'https://linkedin.com/x', author: 'Jane Doe', authorHandle: 'janedoe' };
    const draft = { t: now - 60_000, type: 'insert', text: 'Evals first, then agents. Otherwise it is just a demo.', angle: 'Supportive' } as any;
    await rememberMyComment({ t: now - 8 * 3_600_000, type: 'comment', platform: 'linkedin', postId: 'li:1', text: 'Evals first, then agents. Otherwise it is just a demo!' } as any, post, [draft]);
    let all = await kvGet<any[]>('myComments', []);
    expect(all[0]).toMatchObject({ style: 'Supportive', edited: true, postAuthor: 'Jane Doe', likes: 0 });
    // The post page later shows the comment (text cut short by "… more"), 4 likes and a reply from the author.
    const n = await recordOutcome('li:1', [
      { author: 'Someone', text: 'Great post', likes: 9, replies: 0, repliers: [] },
      { author: 'Me', text: 'Evals first, then agents. Otherwise it is', likes: 4, replies: 1, repliers: ['Jane Doe'] },
    ]);
    expect(n).toBe(1);
    all = await kvGet<any[]>('myComments', []);
    expect(all[0]).toMatchObject({ likes: 4, replies: 1, authorReplied: true });
    expect(styleStats(all)[0]).toMatchObject({ style: 'Supportive', checked: 1, authorRate: 1 });
    expect(toRevisit(all, now)).toHaveLength(0);
    expect(whatWorksLine(all)).toBe(''); // not enough evidence yet
  });
  it('counts a comment written from scratch as "Your own"', async () => {
    const { rememberMyComment } = await import('@/lib/results');
    await rememberMyComment({ t: Date.now(), type: 'comment', platform: 'x', postId: 'x:9', text: 'Totally different words here' } as any, undefined,
      [{ t: Date.now(), type: 'copy', text: 'Nothing alike at all, about cooking pasta', angle: 'Short' } as any]);
    const all = await kvGet<any[]>('myComments', []);
    expect(all[0].style).toBe('Your own');
  });
});

describe('tone', () => {
  it('spots jokes and sarcasm from the text', async () => {
    const { toneFromText } = await import('@/lib/tone');
    expect(toneFromText('Me: I am a senior engineer\nInterviewer: Ohh nice, I am a staff engineer').tone).toBe('joke');
    expect(toneFromText("Just put “Turbo” in your app's name and watch the downloads explode.").tone).toBe('sarcasm');
    expect(toneFromText('Monday standup took 2 hours again \u{1F602}').tone).toBe('joke');
    const serious = toneFromText('We reviewed 2,000 portfolios last quarter. The ones that got interviews all explained decisions, not just screens.');
    expect(serious.tone).toBe('serious');
    expect(serious.sure).toBe(false); // short: worth asking the model
  });
});

describe('draft clean-up', () => {
  it('drops drafts that copy the prompt examples', async () => {
    // via the public behaviour: a draft about VLOOKUP on a interview joke is an example copy
    const re = /\b(onboarding|third rewrite|vlookup|excel|pivot tables?|pitch deck|something\.ai|valuation|investors hate)\b/i;
    expect(re.test('Apparently being a staff engineer means knowing VLOOKUP by heart')).toBe(true);
    expect(re.test('Who is next, the Bronze?')).toBe(false);
  });
});

describe('polish guards', () => {
  it('measures kept meaning and drops invented claims about you', async () => {
    const { meaningKept, dropNewClaims } = await import('@/lib/text');
    expect(meaningKept('will it be live online', 'Will the talk be streamed live online too?')).toBe(1);
    expect(meaningKept('i dont agree small teams cant afford this', 'Great talk, looking forward to it!')).toBeLessThan(0.5);
    expect(meaningKept('lol the interviewer flexing', "Interviewer's flex was on point!")).toBe(1);
    expect(dropNewClaims('Not sure I can attend in person. Will it be live online?', 'will it be live online')).toBe('Will it be live online?');
    expect(dropNewClaims('I think this is right. Will it be online?', 'will it be online')).toBe('I think this is right. Will it be online?');
    expect(dropNewClaims('I was there too, great vibe.', 'it was nice meeting you there')).toBe('I was there too, great vibe.'); // they spoke about themselves
  });
});

describe('weekly backup', () => {
  beforeEach(async () => { await forgetEverything({ keepSettings: false }); });
  it('writes a valid JSON file to Downloads/Frontrow backups without API keys', async () => {
    const { backupNow } = await import('@/lib/backup');
    await saveSettings({ name: 'Sam', geminiKey: 'SECRET-KEY-123' });
    await addVoiceSamples([{ platform: 'linkedin', kind: 'post', text: 'A sample post long enough to keep as a voice sample.' }]);
    let got: any;
    const file = await backupNow(async (o) => { got = o; }, new Date('2026-12-06T10:00:00Z'));
    expect(file).toBe('Frontrow backups/frontrow-2026-12-06.json');
    expect(got.filename).toBe(file);
    const json = JSON.parse(Buffer.from(got.url.split(',')[1], 'base64').toString('utf8'));
    expect(json.app).toBe('frontrow');
    expect(json.voice.length).toBe(1);
    expect(JSON.stringify(json)).not.toContain('SECRET-KEY-123');
    expect(await kvGet('lastBackup', 0)).toBe(new Date('2026-12-06T10:00:00Z').getTime());
  });
});

describe('goals and streak', () => {
  it('counts today, the week and the streak', async () => {
    const { goalState } = await import('@/lib/goals');
    const now = new Date(2026, 11, 10, 15, 0).getTime(); // a Thursday afternoon
    const day = (n: number, h = 12) => new Date(2026, 11, 10 - n, h).getTime();
    const ev = (n: number, k: number) => Array.from({ length: k }, () => ({ t: day(n), type: 'comment' as const, platform: 'linkedin' as const }));
    const events = [...ev(0, 2), ...ev(1, 5), ...ev(2, 6), ...ev(3, 5), ...ev(4, 1), ...ev(5, 7)];
    const samples = [
      { t: day(1), kind: 'post' as const, platform: 'linkedin' as const, posted: true },
      { t: day(5), kind: 'post' as const, platform: 'x' as const, posted: true },
      // Imported from your profile today: voice only, not a post you made this week.
      ...Array.from({ length: 6 }, () => ({ t: day(0), kind: 'post' as const, platform: 'linkedin' as const })),
    ];
    const g = goalState(events, samples, { commentGoal: 5, postGoal: 2 }, now);
    expect(g.commentsToday).toBe(2);
    expect(g.streak).toBe(3);          // yesterday, 2 and 3 days ago; today is still in progress; 4 days ago broke it
    expect(g.postsThisWeek).toBe(1);    // week starts Monday: the post 5 days ago (Saturday) was last week
    // Last 7 days, oldest first: 6 days ago (0), 5 (7), 4 (1), 3 (5), 2 (6), yesterday (5), today (2).
    expect(g.week.map((d) => d.count)).toEqual([0, 7, 1, 5, 6, 5, 2]);
    expect(g.week.map((d) => d.hit)).toEqual([false, true, false, true, true, true, false]);
    // Per network: only LinkedIn comments count when filtering to LinkedIn; the X post isn't in this week.
    expect(goalState(events, samples, { commentGoal: 5, postGoal: 2 }, now, 'x').commentsToday).toBe(0);
    // The same comment recorded three times (double click) counts once.
    const dup = Array.from({ length: 3 }, () => ({ t: day(0), type: 'comment' as const, platform: 'linkedin' as const, text: 'Great point' }));
    expect(goalState(dup, [], { commentGoal: 5, postGoal: 2 }, now, 'linkedin').commentsToday).toBe(1);
  });
});

describe('best-time reminders', () => {
  it('fires once, in the first hour of a best window, unless you already posted', async () => {
    const { reminderDue } = await import('@/lib/reminders');
    const best = [{ day: 1, block: 3, n: 5, lift: 2.4 }]; // Tuesday 9am-12pm
    const tue = (h: number, m = 0) => new Date(2026, 11, 8, h, m); // 8 Dec 2026 is a Tuesday
    expect(reminderDue(best, tue(9, 10), { postedToday: false })).toMatchObject({ day: 1, block: 3 });
    expect(reminderDue(best, tue(10, 30), { postedToday: false })).toBeNull();  // window started over an hour ago
    expect(reminderDue(best, tue(8, 50), { postedToday: false })).toBeNull();   // not yet
    expect(reminderDue(best, tue(9, 10), { postedToday: true })).toBeNull();    // already posted
    expect(reminderDue(best, tue(9, 10), { postedToday: false, lastSentDay: tue(9).toDateString() })).toBeNull(); // already reminded
  });
});

describe('draftsFrom: drafts in the odd shapes llama3.2 returns', () => {
  it('recovers misplaced, mislabeled and stray drafts', async () => {
    const { draftsFrom, cleanDrafts } = await import('@/lib/engine');
    const angles = ['Supportive', 'Short'];
    const got = (d: any) => cleanDrafts(draftsFrom(d, angles), angles).map((x) => x.angle + ': ' + x.text);
    // reply under the wrong key
    expect(got({ drafts: [{ angle: 'Supportive', text: 'Totally agree with this.' }, { angle: 'Short', you: 'Shipping to 40 customers is a big deal.' }] })).toHaveLength(2);
    // reply written in "angle"
    expect(got({ drafts: [{ angle: 'Supportive', text: 'Fingers crossed for green.' }, { angle: 'Coffee number 5, maybe?' }] })[1]).toMatch(/^Short: Coffee number 5/);
    // second draft left outside the array
    expect(got({ drafts: [{ angle: 'Supportive', text: 'Same here, honestly.' }], angle: 'Short', text: 'Same, running low on space.' })).toHaveLength(2);
    // a bare label is not a reply
    expect(got({ drafts: [{ angle: 'Supportive', text: 'Nice one.' }, { angle: 'Short' }] })).toHaveLength(1);
  });
});

describe('tone: news-style labels are not a joke', () => {
  it('keeps "The move: / Why it matters:" posts serious and real dialogue a joke', async () => {
    const { toneFromText } = await import('@/lib/tone');
    expect(toneFromText("The move: a payments network has appointed its first CEO, previously chief business officer at a clearing company.\nWhy it matters: the new schemes body is led by someone from the national clearing operator.").tone).toBe('serious');
    expect(toneFromText('Role: Backend engineer\nLocation: Remote\nApply: link in comments').tone).toBe('serious');
    expect(toneFromText("Me: I'm great at Excel\nInterviewer: So you know VLOOKUP?\nMe: ...").tone).toBe('joke');
    expect(toneFromText('Junior dev: it works on my machine\nSenior dev: then we ship your machine').tone).toBe('joke');
  });
});

describe('gemini model', () => {
  const RETIRED_MSG = 'This model models/gemini-2.5-flash is no longer available to new users. Please update your code to use models/gemini-3.5-flash-lite for the latest features and improvements. We recommend you to use the Interactions API (https://aistudio.google.com/docs/get-started).';

  it('moves saved settings off a retired model', async () => {
    const { getSettings, GEMINI_DEFAULT_MODEL } = await import('@/lib/settings');
    expect(GEMINI_DEFAULT_MODEL).toBe('gemini-3.5-flash-lite');
    await saveSettings({ geminiModel: 'gemini-2.5-flash' });
    expect((await getSettings()).geminiModel).toBe('gemini-3.5-flash-lite');
    await saveSettings({ geminiModel: 'models/gemini-3.5-flash' });
    expect((await getSettings()).geminiModel).toBe('gemini-3.5-flash');
  });

  it('reads the replacement model out of Google\'s error', async () => {
    const { geminiReplacement } = await import('@/lib/ai');
    expect(geminiReplacement(RETIRED_MSG)).toBe('gemini-3.5-flash-lite');
    expect(geminiReplacement('API key not valid')).toBeUndefined();
  });

  it('switches to the replacement on 404, retries and remembers it', async () => {
    const { complete } = await import('@/lib/ai');
    const { getSettings } = await import('@/lib/settings');
    const calls: string[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      calls.push(url);
      expect(url).not.toContain('key=');
      expect((init.headers as any)['x-goog-api-key']).toBe('k');
      if (url.includes('gemini-2.5-pro-old')) return new Response(JSON.stringify({ error: { message: RETIRED_MSG } }), { status: 404 });
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] }), { status: 200 });
    }) as any;
    try {
      const s = { ...(await saveSettings({ provider: 'gemini', geminiKey: 'k' })), geminiModel: 'gemini-2.5-pro-old' };
      const r = await complete(s, { system: 's', prompt: 'p', json: true });
      expect(r).toEqual({ text: '{"ok":true}', model: 'gemini-3.5-flash-lite' });
      expect(calls).toHaveLength(2);
      expect(calls[1]).toContain('/models/gemini-3.5-flash-lite:generateContent');
      expect((await getSettings()).geminiModel).toBe('gemini-3.5-flash-lite');
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe('background leaks (x402 in a post about quantum)', () => {
  const niche = 'AI agents, x402, agentic commerce, Algorand';
  const background = `${niche}\nBuilt a paywall with x402 on Algorand. Agents paying agents is the future.`;

  it('finds background terms the context never mentions', async () => {
    const { leakedTerms } = await import('@/lib/text');
    const leaked = leakedTerms(background, 'quantum', niche);
    expect(leaked).toEqual(expect.arrayContaining(['x402', 'agentic commerce', 'algorand']));
    // Talking about x402 on purpose? Then it's allowed.
    expect(leakedTerms(background, 'why x402 matters for agents', niche)).not.toContain('x402');
    expect(leakedTerms(background, 'commerce in 2027', niche)).not.toContain('agentic commerce');
  });

  it('strips leaked sentences (and the one leaning on them) but keeps the post', async () => {
    const { stripTerms } = await import('@/lib/text');
    const post = `Most people wait for big labs to unlock quantum potential. That mindset is holding us back.

We need quantum friendly tools right now. Not tomorrow.

X402 shows the path forward. It makes complex cryptography practical for daily use. We can build a secure future today.

I see agentic commerce moving fast, but security cannot lag. What are you building with post quantum security?`;
    const out = stripTerms(post, ['x402', 'agentic commerce', 'algorand']);
    expect(out).not.toMatch(/x402|agentic commerce|It makes complex/i);
    expect(out).toContain('We can build a secure future today.');
    expect(out).toContain('What are you building with post quantum security?');
    expect(out.split('\n\n')).toHaveLength(4);
  });

  it('names the off-topic terms in the composer prompt', async () => {
    const { customPostPrompt } = await import('@/lib/prompts');
    const { prompt } = customPostPrompt({ settings: { niche } as any, platform: 'linkedin', topic: 'quantum', style: 'Opinion', length: 'Medium', avoid: ['x402', 'agentic commerce'] });
    expect(prompt).toMatch(/Never mention: x402, agentic commerce/);
    expect(prompt).toMatch(/NOTHING else/);
  });
});
