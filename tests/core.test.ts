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
