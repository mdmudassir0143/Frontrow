// @vitest-environment happy-dom
// Frontrow's post readers against sanitized snapshots of real LinkedIn and X pages (tests/fixtures).
// If a site changes its layout, re-capture the snapshot and these tests show exactly what broke.
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { linkedin } from '@/content/linkedin';
import { x } from '@/content/x';

const fixture = (name: string) => readFileSync(resolve(process.cwd(), 'tests/fixtures', name), 'utf8');

/**
 * Put a snapshot into the page exactly as captured. Sites build their DOM with script, which allows
 * nesting the HTML parser would "fix" (e.g. blocks inside <p>), splitting the post apart. Parsing as
 * XHTML keeps the structure intact.
 */
function load(name: string) {
  const xhtml = fixture(name)
    .replace(/<(br|hr|img|input|wbr|meta|link)(\s[^>]*)?>/g, (_m, tag, attrs = '') => `<${tag}${attrs.replace(/\/$/, '')}/>`)
    .replace(/&nbsp;/g, '&#160;');
  const doc = new DOMParser().parseFromString(`<main xmlns="http://www.w3.org/1999/xhtml">${xhtml}</main>`, 'application/xhtml+xml');
  if (doc.querySelector('parsererror')) throw new Error(`Could not parse ${name}`);
  document.body.replaceChildren(document.importNode(doc.documentElement, true));
}

describe('LinkedIn reader (new feed layout)', () => {
  beforeEach(() => {
    window.history.pushState({}, '', '/feed/');
    load('linkedin-post.html');
  });

  it('finds the post and reads author, text, counts and a real post link', () => {
    const posts = linkedin.findPosts();
    expect(posts).toHaveLength(1);
    const p = linkedin.extract(posts[0])!;
    expect(p).not.toBeNull();
    expect(p.author).toBe('Alex Example');
    expect(p.text.length).toBeGreaterThan(20);
    expect(p.text).not.toMatch(/more$/);
    expect(p.metrics.comments).toBeGreaterThan(0);
    expect(p.url).toBe('https://www.linkedin.com/feed/update/urn:li:activity:1000000000000000001/');
    expect(linkedin.badgeAnchor(posts[0])).not.toBeNull();
  });

  it('reads the visible comments and comment threads', () => {
    const el = linkedin.findPosts()[0];
    expect(linkedin.comments(el).length).toBe(4);
    const threads = linkedin.commentThreads(el);
    expect(threads.length).toBe(4);
    expect(threads.every((t) => t.text.length > 3 && !/more$/.test(t.text))).toBe(true);
    expect(threads.every((t) => t.author.length > 0)).toBe(true); // "View Riley Test's comment."
    expect(linkedin.comments(el).every((c) => c.author.length > 0)).toBe(true);
  });

  it('tells the Comment action button apart from the submit button', () => {
    const el = linkedin.findPosts()[0];
    const action = el.querySelector('button[aria-label="Comment"]')!;
    expect(linkedin.classifyClick(action)?.type).toBe('open');
    // Typing a reply adds an editor and a plain "Comment" submit button with no aria-label.
    el.insertAdjacentHTML('beforeend', '<div contenteditable="true">My reply text here</div><button type="button">Comment</button>');
    const submit = [...el.querySelectorAll('button')].find((b) => !b.getAttribute('aria-label') && b.textContent === 'Comment')!;
    const sig = linkedin.classifyClick(submit)!;
    expect(sig.type).toBe('comment');
    expect(sig.text).toBe('My reply text here');
  });

  it('spots "… more" as expanding the post', () => {
    const el = linkedin.findPosts()[0];
    const more = el.querySelector('[data-testid="expandable-text-button"]')!;
    expect(linkedin.classifyClick(more)?.type).toBe('expand');
  });
});

describe('X reader (post page with replies)', () => {
  beforeEach(() => {
    window.history.pushState({}, '', '/user1/status/1000000000000000112');
    load('x-status.html');
  });

  it('reads posts and skips the ad', () => {
    const posts = x.findPosts();
    expect(posts.length).toBe(5);
    const read = posts.map((p) => x.extract(p));
    expect(read[0]).toMatchObject({ id: 'x:1000000000000000112', authorHandle: 'user1', platform: 'x' });
    expect(read.filter(Boolean).length).toBe(3); // the ad has no timestamp (and short replies are skipped)
  });

  it('finds the focused post and reads its replies with likes', () => {
    const main = x.focusedPost()!;
    expect(x.extract(main)?.id).toBe('x:1000000000000000112');
    const threads = x.commentThreads(main);
    expect(threads.length).toBeGreaterThanOrEqual(3);
    expect(threads[0].handle).toBe('user2');
    expect(threads[0].likes).toBeGreaterThanOrEqual(0);
  });

  it('classifies the reply button as opening a reply', () => {
    const main = x.focusedPost()!;
    expect(x.classifyClick(main.querySelector('[data-testid="reply"]')!)?.type).toBe('open');
  });
});
