import { describe, it, expect, beforeEach } from 'vitest';
import {
  EMPTY_BRAND, addBrandSuggestions, brandAngle, brandBlock, connectionTargets, dismissBrandSuggestion, fillEmptyBrand, getBrand,
  matchesTarget, parseBrandLearn, saveBrand, xFunny, type Brand, type BrandSuggestion,
} from '@/lib/brand';
import { scorePost } from '@/lib/scoring';
import { commentAngles, commentPrompt, ideasPrompt } from '@/lib/prompts';
import { forgetEverything, ingestPosts } from '@/lib/engine';
import { kvGet } from '@/lib/db';
import type { ScrapedPost } from '@/lib/types';

const brand = (o: Partial<Brand> = {}): Brand => ({ ...EMPTY_BRAND, ...o });
const settings = { name: 'Sam', niche: 'dev tools', tone: 'direct' } as any;

describe('brand matching', () => {
  it('finds the people you want to connect with in a headline', () => {
    const t = connectionTargets(brand({ connections: 'CTO, Founders, engineering managers' }));
    expect(t).toEqual(['cto', 'founders', 'engineering managers']);
    expect(matchesTarget('Jane Doe Co-founder & CTO at Acme', t)).toBe('cto');
    expect(matchesTarget('Jane Doe Founder, Acme', t)).toBe('founders');
    expect(matchesTarget('Bob Manager of Engineering at X', t)).toBe('engineering managers');
    expect(matchesTarget('Bob Product designer', t)).toBeNull();
    expect(matchesTarget('', t)).toBeNull();
  });

  it('spots posts that touch a pillar or belief', () => {
    const b = brand({ pillars: 'AI agents\nEngineering leadership', beliefs: 'Evals matter more than the model you pick' });
    expect(brandAngle(b, 'We deployed three agents last week and they keep failing.')).toBe('AI agents');
    expect(brandAngle(b, 'Our evals caught a regression before the model swap.')).toMatch(/Evals/);
    expect(brandAngle(b, 'My cat learned to open the fridge.')).toBeNull();
  });

  it('keeps X funny unless your X persona says otherwise', () => {
    expect(xFunny(brand())).toBe(true);
    expect(xFunny(brand({ xPersona: 'sharp builder, dry humour' }))).toBe(true);
    expect(xFunny(brand({ xPersona: 'serious researcher, direct opinions, no fluff' }))).toBe(false);
    expect(xFunny(brand({ xPersona: 'Straight talk with no jokes' }))).toBe(false);
    expect(xFunny(brand({ xPersona: 'Sharp and direct, without humour' }))).toBe(false);
    expect(xFunny(brand({ xPersona: 'Meme-friendly, Hot takes' }))).toBe(true);
  });
});

describe('brand in scoring', () => {
  it('ranks posts by people you want to meet higher, and says why', () => {
    const base = { topics: ['cooking'], metrics: { likes: 5, comments: 2, reposts: 0 }, postedAt: Date.now() - 3600_000, author: 'Jane' };
    const ctx = { interest: {}, affinity: {}, niche: [], targets: ['cto'] };
    const target = scorePost({ ...base, authorHeadline: 'CTO at Acme' }, ctx);
    const other = scorePost({ ...base, authorHeadline: 'Chef' }, ctx);
    expect(target.score).toBeGreaterThan(other.score + 10);
    expect(target.reasons.join(' ')).toMatch(/want to connect with \(cto\)/);
  });

  it('does not change scores when you have not named anyone', () => {
    const p = { topics: ['ai'], metrics: { likes: 5, comments: 2, reposts: 0 }, postedAt: Date.now(), author: 'Jane', authorHeadline: 'CTO' };
    const noTargets = scorePost(p, { interest: {}, affinity: {}, niche: ['ai'] });
    const oldWeights = scorePost(p, { interest: {}, affinity: {}, niche: ['ai'], weights: { topic: 0.35, recency: 0.2, velocity: 0.2, crowd: 0.1, author: 0.15 } as any });
    expect(noTargets.score).toBe(oldWeights.score);
  });
});

describe('brand in prompts', () => {
  const b = brand({
    positioning: 'The engineer who makes AI agents reliable',
    story: 'Led payments at a fintech.',
    connections: 'CTO', connectionIntent: 'future clients',
    pillars: 'AI agents', beliefs: 'Evals matter more than the model',
    xPersona: 'serious researcher, direct opinions',
  });
  const post = (platform: 'x' | 'linkedin', text: string) => ({ platform, author: 'Jane', authorHeadline: 'CTO', text });

  it('puts the brand in the prompt and only the real facts about them', () => {
    const block = brandBlock(b, { platform: 'x' });
    expect(block).toMatch(/Wants to be known as: The engineer/);
    expect(block).toMatch(/ONLY facts about them/);
    expect(block).toMatch(/How they show up on X/);
    expect(brandBlock(brand())).toBe('');
  });

  it('writes "Your take" on posts that touch their brand, and conversation starters for target people', () => {
    expect(commentAngles('linkedin', 'Agents in production need guardrails and long writeups about failures that happen.', 'quick', 'serious', { onBrand: true })).toEqual(['Supportive', 'Your take']);
    expect(commentAngles('linkedin', 'x', 'all', 'serious', { onBrand: true })).toContain('Your take');
    expect(commentAngles('linkedin', 'x', 'more', 'serious', { onBrand: true })).not.toContain('Your take');
    const p = commentPrompt({ settings, brand: b, target: 'cto', angle: 'AI agents', post: post('linkedin', 'Our AI agents keep failing in production.') });
    expect(p.system).toMatch(/THEIR BRAND/);
    expect(p.system).toMatch(/Build THEIR BRAND/);
    expect(p.prompt).toMatch(/people they want to build relationships with \(cto, for: future clients\)/);
    expect(p.prompt).toMatch(/"Your take"/);
  });

  it('drops the forced jokes on X when their X persona is not funny', () => {
    const text = 'We just shipped v2 of our CLI after 6 months of work.';
    expect(commentAngles('x', text, 'quick', 'serious', { xFunny: false })).not.toContain('Sarcastic');
    const p = commentPrompt({ settings, brand: b, post: post('x', text) });
    expect(p.system).not.toMatch(/X vibe: be FUNNY/);
    expect(p.system).toMatch(/serious researcher/);
    const plain = commentPrompt({ settings, post: post('x', text) });
    expect(plain.system).toMatch(/X vibe: be FUNNY/);
  });

  it('asks ideas to serve a pillar', () => {
    const p = ideasPrompt({ settings, brand: b });
    expect(p.system).toMatch(/content pillars/);
    expect(p.prompt).toMatch(/"pillar"/);
    expect(ideasPrompt({ settings }).prompt).not.toMatch(/"pillar"/);
  });
});

describe('learning the brand', () => {
  beforeEach(async () => { await forgetEverything({ keepSettings: false }); });

  it('reads a messy model answer', () => {
    const { learned, proposals } = parseBrandLearn({
      summary: 'You come across as a practical builder.', themes: ['ai agents', 'evals', ''], beliefs: 'Ship small\nMeasure first',
      thinking: 'Starts from a failure.', gaps: [], positioning: '', pillars: ['AI agents', 'Evals'], connections: 'CTOs',
    });
    expect(learned.themes).toEqual(['ai agents', 'evals']);
    expect(learned.beliefs).toEqual(['Ship small', 'Measure first']);
    expect(proposals.pillars).toBe('AI agents\nEvals');
    expect(proposals.positioning).toBeUndefined();
  });

  it('fills empty fields, suggests the rest, and remembers dismissals', async () => {
    await saveBrand({ positioning: 'Mine' });
    const filled = await fillEmptyBrand({ positioning: 'Theirs', pillars: 'AI' });
    expect(filled).toEqual(['pillars']);
    expect((await getBrand()).positioning).toBe('Mine');
    await addBrandSuggestions({ positioning: 'Theirs', pillars: 'AI' }, 'profile');
    let s = await kvGet<BrandSuggestion[]>('brandSuggestions', []);
    expect(s.map((x) => x.field)).toEqual(['positioning']); // pillars already says "AI"
    await dismissBrandSuggestion(s[0]);
    await addBrandSuggestions({ positioning: 'Theirs' }, 'activity');
    s = await kvGet<BrandSuggestion[]>('brandSuggestions', []);
    expect(s).toEqual([]);
  });

  it('scores the feed with your target connections', async () => {
    await saveBrand({ connections: 'CTO' });
    const mk = (id: string, headline: string): ScrapedPost => ({
      id, platform: 'linkedin', url: `https://www.linkedin.com/feed/update/${id}/`, author: id, authorHandle: id, authorHeadline: headline,
      text: 'Some thoughts on hiring this year.', postedAt: Date.now() - 3600_000, metrics: { likes: 5, comments: 2, reposts: 0 },
    });
    const r = await ingestPosts([mk('a', 'CTO at Acme'), mk('b', 'Student')]);
    expect(r.a.score).toBeGreaterThan(r.b.score);
    expect(r.a.reasons.join(' ')).toMatch(/connect/);
  });
});

describe('professions', () => {
  it('tells the AI the profession, by name', async () => {
    expect(brandBlock(brand({ profession: 'developer' }))).toMatch(/Profession: Developer/);
    expect(brandBlock(brand({ profession: 'Architect' }))).toMatch(/Profession: Architect/);
  });

  it('only suggests choices that exist in the dropdowns, with no commas inside', async () => {
    const { PROFESSIONS } = await import('@/lib/professions');
    const o = await import('@/components/dashboard/brandOptions');
    const all = (g: (string | { items: string[] })[]) => g.flatMap((x) => (typeof x === 'string' ? [x] : x.items));
    for (const p of PROFESSIONS) {
      for (const c of p.connections) expect(all(o.CONNECTIONS)).toContain(c);
      for (const i of p.intents) expect(o.INTENTS).toContain(i);
      for (const m of p.motivations) expect(o.MOTIVATIONS).toContain(m);
      for (const t of p.thinking) expect(o.THINKING).toContain(t);
      expect(o.LINKEDIN_PERSONAS).toContain(p.linkedinPersona);
      expect(o.X_PERSONAS).toContain(p.xPersona);
      for (const x of [...p.pillars, ...p.connections, ...p.intents, ...p.motivations, ...p.thinking]) expect(x).not.toMatch(/[,;]/);
    }
  });
});
