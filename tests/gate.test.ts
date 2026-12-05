import { describe, it, expect, vi, afterEach } from 'vitest';
import { completeJSON, aiBusy } from '@/lib/ai';
import { DEFAULT_SETTINGS } from '@/lib/settings';

// A fake Ollama: /api/tags lists one model; /api/chat streams a reply slowly and records overlap.
function fakeOllama(log: string[]) {
  let active = 0, maxActive = 0;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/api/tags')) return new Response(JSON.stringify({ models: [{ name: 'qwen3.5:9b', size: 6e9 }] }));
    const body = JSON.parse(String(init?.body));
    const tag = body.messages[1].content;
    active++; maxActive = Math.max(maxActive, active); log.push(`start ${tag}`);
    const signal = init?.signal as AbortSignal | undefined;
    const stream = new ReadableStream({
      async start(c) {
        const enc = new TextEncoder();
        for (const piece of ['{"drafts":[{"angle":"A","text":"', tag, '"}]}']) {
          await new Promise((r) => setTimeout(r, 40));
          if (signal?.aborted) { active--; log.push(`aborted ${tag}`); c.error(new Error('aborted')); return; }
          c.enqueue(enc.encode(JSON.stringify({ message: { content: piece } }) + '\n'));
        }
        active--; log.push(`end ${tag}`); c.close();
      },
    });
    return new Response(stream);
  });
  return () => maxActive;
}

afterEach(() => vi.unstubAllGlobals());

describe('one AI request at a time', () => {
  it('never runs two at once, and your request goes before queued background work', async () => {
    const log: string[] = [];
    const max = fakeOllama(log);
    const s = { ...DEFAULT_SETTINGS };
    const bg1 = completeJSON(s, { system: '', prompt: 'bg1', priority: 'background' }).catch((e) => e);
    await new Promise((r) => setTimeout(r, 10));
    const bg2 = completeJSON(s, { system: '', prompt: 'bg2', priority: 'background' }).catch((e) => e);
    const mine = completeJSON(s, { system: '', prompt: 'mine', priority: 'user' });
    const r = await mine;
    await Promise.all([bg1, bg2]);
    expect(max()).toBe(1);                    // never two at once
    expect(r.data.drafts[0].text).toBe('mine');
    expect(log).toContain('aborted bg1');      // yours stopped the running background request
    expect(log.indexOf('start mine')).toBeLessThan(log.indexOf('start bg2')); // and jumped the queue
    expect(aiBusy()).toBe(false);
  });
  it('stops when you cancel', async () => {
    const log: string[] = [];
    fakeOllama(log);
    const ctrl = new AbortController();
    const p = completeJSON({ ...DEFAULT_SETTINGS }, { system: '', prompt: 'x', signal: ctrl.signal }).catch((e) => e.message);
    setTimeout(() => ctrl.abort(), 50);
    expect(await p).toMatch(/Cancelled/);
    expect(log).toContain('aborted x');
  });
});
