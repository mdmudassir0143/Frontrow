import { describe, expect, it } from 'vitest';
import { humanizeComment, humanizePost } from '@/lib/text';
import { commentPrompt, customPostPrompt, firstName, ideasPrompt, REWRITES } from '@/lib/prompts';
import { DEFAULT_SETTINGS } from '@/lib/settings';

describe('humanizeComment', () => {
  it('drops bot openers but keeps the point', () => {
    expect(humanizeComment('Great point! The second rewrite is where it clicks.')).toBe('The second rewrite is where it clicks.');
    expect(humanizeComment('Absolutely! ok')).toBe('Absolutely! ok');
  });
  it('drops a tacked-on engagement question', () => {
    expect(humanizeComment('Shipping beats polishing every time. Thoughts?')).toBe('Shipping beats polishing every time.');
    expect(humanizeComment('Thoughts?')).toBe('Thoughts?');
  });
  it('keeps at most one exclamation mark', () => {
    expect(humanizeComment('Congrats Sam! Huge week! Enjoy it!')).toBe('Congrats Sam! Huge week. Enjoy it.');
  });
  it('swaps corporate words and keeps their form', () => {
    expect(humanizeComment('Leveraging evals helps. We utilized them.')).toBe('Using evals helps. We used them.');
  });
  it('drops wrapping quotes and filler sentences', () => {
    expect(humanizeComment('"This really resonates. The onboarding bit is so real."')).toBe('The onboarding bit is so real.');
  });
});

describe('humanizePost', () => {
  it('drops a closing comment-farming line', () => {
    expect(humanizePost('I rewrote it three times.\n\nThe third stuck.\n\nAgree?')).toBe('I rewrote it three times.\n\nThe third stuck.');
    expect(humanizePost('Line one.\n\nThoughts? 👇')).toBe('Line one.');
  });
});

describe('prompts sound human', () => {
  const post = { id: 'p', platform: 'linkedin' as const, author: 'Priya Sharma', text: 'Shipped our new onboarding today after three rewrites. The second one taught me the most.', comments: [] } as any;
  it('comment prompt carries the human guide, first name and the person\'s own comments first', () => {
    const { system, prompt } = commentPrompt({
      settings: DEFAULT_SETTINGS, post, mode: 'all',
      examples: [
        { kind: 'post', platform: 'linkedin', text: 'A long post about hiring.' },
        { kind: 'comment', platform: 'linkedin', text: 'ha same, took me a year' },
        { kind: 'comment', platform: 'x', text: 'this is the way' },
      ] as any,
    });
    expect(system).toContain('HOW REAL PEOPLE COMMENT');
    expect(system).toContain('MAKE IT A CONNECTION');
    expect(prompt).toContain('first name: Priya');
    expect(prompt.indexOf('ha same')).toBeLessThan(prompt.indexOf('hiring'));
    expect(prompt).toContain('different lengths and shapes');
  });
  it('post prompts carry the human post guide', () => {
    expect(ideasPrompt({ settings: DEFAULT_SETTINGS }).system).toContain('NOT A CONTENT MACHINE');
    expect(customPostPrompt({ settings: DEFAULT_SETTINGS, platform: 'linkedin', topic: 'hiring', style: 'Auto', length: 'Short' }).system).toContain('NOT A CONTENT MACHINE');
  });
  it('first names only for real-looking names', () => {
    expect(firstName('Priya Sharma, PhD')).toBe('Priya');
    expect(firstName('Dr. Alan Turing')).toBe('Alan');
    expect(firstName('OpenAI')).toBe('');
    expect(firstName('@levelsio')).toBe('');
  });
  it('offers a More human rewrite', () => expect(REWRITES).toContain('Natural'));
});
