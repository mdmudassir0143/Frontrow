// The app's core operations, shared by the background worker and the dashboard.
import { db, kvGet, kvSet, type WeightMap } from './db';
import { getSettings, nicheList, linkedinSlug, xHandle } from './settings';
import { extractTopics, hashText, humanizeComment, jaccard, scrubCliches, tokenize } from './text';
import { scorePost } from './scoring';
import { completeJSON, partialItems } from './ai';
import { commentPrompt, customPostPrompt, ideasPrompt } from './prompts';
import { addVoiceSamples, getVoice, retrieveExamples } from './memory';
import { getTrends } from './trends';
import type { Draft, HumanComment, PostIdea, ScrapedPost, Settings, StoredPost } from './types';

export interface ScoreResult { score: number; reasons: string[]; hot: boolean; mine: boolean }

export function isMine(p: Pick<ScrapedPost, 'platform' | 'authorHandle'>, s: Settings): boolean {
  const h = p.authorHandle.toLowerCase();
  if (!h) return false;
  return p.platform === 'x' ? h === xHandle(s) && !!xHandle(s) : h === linkedinSlug(s) && !!linkedinSlug(s);
}

async function scoreContext(s: Settings) {
  return {
    interest: await kvGet<WeightMap>('interest', {}),
    affinity: await kvGet<WeightMap>('affinity', {}),
    niche: nicheList(s),
    weights: s.weights,
  };
}

/** Save posts seen in the feed (tracking metric history) and score them. */
export async function ingestPosts(scraped: ScrapedPost[]): Promise<Record<string, ScoreResult>> {
  const s = await getSettings();
  const ctx = await scoreContext(s);
  const now = Date.now();
  const out: Record<string, ScoreResult> = {};
  const rows: StoredPost[] = [];
  const mineSamples: Parameters<typeof addVoiceSamples>[0] = [];
  const existing = await db.posts.bulkGet(scraped.map((p) => p.id));

  scraped.forEach((p, i) => {
    const prev = existing[i];
    const history = prev?.metricsHistory ? [...prev.metricsHistory] : [];
    const last = history[history.length - 1];
    if (!last || now - last.t > 10 * 60_000) history.push({ ...p.metrics, t: now });
    const mine = isMine(p, s);
    const row: StoredPost = {
      ...p,
      text: p.text || prev?.text || '',
      postedAt: p.postedAt ?? prev?.postedAt ?? null,
      firstSeen: prev?.firstSeen ?? now,
      lastSeen: now,
      metricsHistory: history.slice(-12),
      topics: prev?.topics?.length && prev.text === p.text ? prev.topics : extractTopics(`${p.text}`, 8),
      mine,
      score: 0,
      reasons: [],
      commented: prev?.commented,
      dismissed: prev?.dismissed,
      comments: p.comments?.length ? p.comments : prev?.comments,
    };
    const { score, reasons } = scorePost(row, ctx, now);
    row.score = mine ? 0 : score;
    row.reasons = reasons;
    rows.push(row);
    out[p.id] = { score: row.score, reasons, hot: !mine && score >= s.hotThreshold, mine };
    if (mine && !s.paused) mineSamples.push({ platform: p.platform, kind: 'post', text: p.text, source: p.url, t: p.postedAt ?? now });
  });
  if (!s.paused) {
    await db.posts.bulkPut(rows);
    await learnHumanComments(scraped.filter((p) => !isMine(p, s)), s);
  }
  if (mineSamples.length) await addVoiceSamples(mineSamples);
  return out;
}

/** Re-score everything stored (e.g. after interests change). */
export async function rescoreAll() {
  const s = await getSettings();
  const ctx = await scoreContext(s);
  const posts = await db.posts.toArray();
  for (const p of posts) {
    const r = scorePost(p, ctx);
    p.score = p.mine ? 0 : r.score;
    p.reasons = r.reasons;
  }
  await db.posts.bulkPut(posts);
}

// ---------- Comment drafts (streamed, deduplicated, drafted ahead) ----------

type Partial = (drafts: Draft[]) => void;
/** Bump when the comment prompt changes, so drafts written with an older one are rewritten. */
const COMMENT_PROMPT_V = 4;
interface InFlight { promise: Promise<CommentResult>; listeners: Set<Partial>; last: Draft[]; background: boolean; ctrl: AbortController }
const inFlight = new Map<string, InFlight>();
let lastInteractive = 0;

function cleanDrafts(raw: { angle?: string; text?: string }[]): Draft[] {
  return raw
    .filter((d) => d && typeof d.text === 'string' && d.text.trim())
    .map((d) => ({ angle: String(d.angle || 'Draft'), text: humanizeComment(String(d.text).trim()) }))
    .filter((d) => d.text.length > 3 && d.text.toLowerCase() !== d.angle.toLowerCase())
    .slice(0, 5);
}

/** Comments by others that got likes, closest in topic to this post. */
async function humanExamplesFor(post: Pick<StoredPost, 'text' | 'platform'>) {
  const all = await kvGet<HumanComment[]>('humanComments', []);
  const words = tokenize(post.text);
  return all
    .map((c) => ({ c, sim: jaccard(words, tokenize(c.text)) + (c.platform === post.platform ? 0.05 : 0) + Math.min(0.1, c.likes / 500) }))
    .sort((a, b) => b.sim - a.sim)
    .slice(0, 4)
    .map(({ c }) => ({ text: c.text, likes: c.likes }));
}

export interface CommentResult { drafts: Draft[]; model: string; usedComments?: number; complete?: boolean }

/**
 * Comment drafts. `quick` (default) writes the two best replies fast; `more` adds the other angles
 * to what's cached. Background calls (draft-ahead) give way to anything you ask for.
 */
export async function suggestComments(postId: string, { regenerate = false, post: given, onPartial, background = false, mode = 'quick' }: {
  regenerate?: boolean; post?: ScrapedPost; onPartial?: Partial; background?: boolean; mode?: 'quick' | 'more';
} = {}): Promise<CommentResult> {
  const key = `comment:${postId}`;
  const flightKey = `${key}:${mode}`;
  if (!background) lastInteractive = Date.now();
  const cached = await db.suggestions.get(key);
  const fresh = cached?.drafts?.length && cached.v === COMMENT_PROMPT_V ? cached : undefined;

  if (mode === 'quick' && !regenerate) {
    if (fresh) return { drafts: fresh.drafts!, model: fresh.model, usedComments: fresh.usedComments ?? 0, complete: !!fresh.complete };
    const running = inFlight.get(flightKey);
    if (running) {
      if (running.background && !background && !running.last.length) {
        // Draft-ahead started this but hasn't written anything yet: the fast model will beat it.
        running.ctrl.abort();
      } else {
        if (onPartial) { running.listeners.add(onPartial); if (running.last.length) onPartial(running.last); }
        running.background = running.background && background;
        return running.promise.finally(() => onPartial && running.listeners.delete(onPartial));
      }
    }
  }
  if (mode === 'more') {
    if (fresh?.complete) return { drafts: fresh.drafts!, model: fresh.model, usedComments: fresh.usedComments ?? 0, complete: true };
    const running = inFlight.get(flightKey);
    if (running) return running.promise;
  }

  const stored = await db.posts.get(postId);
  const post = stored ? { ...stored, comments: given?.comments?.length ? given.comments : stored.comments } : given;
  if (!post) throw new Error('This post is no longer in memory. Scroll past it again and retry.');
  const base = mode === 'more' ? (fresh?.drafts ?? []) : [];

  // Something you asked for goes first: stop background drafts and put them back in the queue.
  if (!background) {
    for (const [k, f] of inFlight) {
      if (f.background && k !== flightKey) { f.ctrl.abort(); prefetchQueue.unshift(k.slice('comment:'.length, k.lastIndexOf(':'))); }
    }
  }
  const entry: InFlight = { promise: null as any, listeners: new Set(onPartial ? [onPartial] : []), last: [], background, ctrl: new AbortController() };
  entry.promise = (async () => {
    const s = await getSettings();
    const [voice, examples, humanExamples] = await Promise.all([getVoice(), retrieveExamples(s, post.text, 3), humanExamplesFor(post)]);
    const { data, model } = await completeJSON<{ drafts: Draft[] }>(s, {
      ...commentPrompt({ settings: s, voice, examples, post, humanExamples, mode, already: base }),
      // Always the comment model, also for draft-ahead: on a 16 GB Mac Ollama holds only one large
      // model, so drafting ahead with a different one would evict the model you're about to need.
      purpose: 'fast',
      signal: entry.ctrl.signal,
      onText: (soFar) => {
        const items = partialItems(soFar);
        if (!items.length) return;
        entry.last = [...base, ...items.map((d) => ({ angle: d.angle, text: d.text }))];
        entry.listeners.forEach((l) => l(entry.last));
      },
    });
    const added = cleanDrafts(Array.isArray(data.drafts) ? data.drafts : []);
    if (!added.length) throw new Error('The model did not return any drafts. Try again.');
    const drafts = [...base, ...added].slice(0, 6);
    const usedComments = post.comments?.length ?? 0;
    const complete = mode === 'more';
    await db.suggestions.put({ key, createdAt: Date.now(), model, drafts, usedComments, v: COMMENT_PROMPT_V, complete });
    return { drafts, model, usedComments, complete };
  })();
  inFlight.set(flightKey, entry);
  try {
    return await entry.promise;
  } finally {
    if (inFlight.get(flightKey) === entry) inFlight.delete(flightKey);
  }
}

// Draft-ahead: while you scroll, write drafts for the best posts so they're ready when you open one.
const prefetchQueue: string[] = [];
let prefetching = false;

export async function prefetchHot(results: Record<string, ScoreResult>) {
  const s = await getSettings();
  if (!s.prefetch || s.paused) return;
  const hot = Object.entries(results).filter(([, r]) => r.hot && !r.mine).sort((a, b) => b[1].score - a[1].score).map(([id]) => id);
  for (const id of hot) {
    if (prefetchQueue.includes(id) || inFlight.has(`comment:${id}:quick`)) continue;
    if ((await db.suggestions.get(`comment:${id}`))?.v === COMMENT_PROMPT_V) continue;
    prefetchQueue.push(id);
  }
  prefetchQueue.splice(4); // keep it to the few best; the feed moves on
  if (!prefetching) runPrefetch();
}

async function runPrefetch() {
  prefetching = true;
  try {
    while (prefetchQueue.length) {
      // Give way to anything you asked for yourself.
      while ([...inFlight.values()].some((f) => !f.background) || Date.now() - lastInteractive < 4000) {
        await new Promise((r) => setTimeout(r, 1500));
      }
      const id = prefetchQueue.shift()!;
      await suggestComments(id, { background: true }).catch(() => {});
    }
  } finally {
    prefetching = false;
  }
}

/** Keep liked comments by others as a reference for natural, human tone. */
export async function learnHumanComments(posts: ScrapedPost[], s: Settings) {
  const fresh: HumanComment[] = [];
  for (const p of posts) {
    for (const c of p.comments || []) {
      if (c.likes < 2 || c.text.length < 30 || c.text.length > 500) continue;
      if (s.name && c.author && c.author.toLowerCase() === s.name.toLowerCase()) continue;
      fresh.push({ id: hashText(c.text), platform: p.platform, text: c.text, likes: c.likes, topics: extractTopics(c.text, 5), t: Date.now() });
    }
  }
  if (!fresh.length) return;
  const all = await kvGet<HumanComment[]>('humanComments', []);
  const byId = new Map(all.map((c) => [c.id, c]));
  for (const c of fresh) byId.set(c.id, { ...byId.get(c.id), ...c, likes: Math.max(c.likes, byId.get(c.id)?.likes || 0) });
  const kept = [...byId.values()].sort((a, b) => b.likes - a.likes).slice(0, 150);
  await kvSet('humanComments', kept);
}

export const todayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export async function postIdeas({ regenerate = false } = {}): Promise<{ ideas: PostIdea[]; model: string }> {
  const key = `ideas:${todayKey()}`;
  if (!regenerate) {
    const cached = await db.suggestions.get(key);
    if (cached?.ideas?.length) return { ideas: cached.ideas, model: cached.model };
  }
  const s = await getSettings();
  const interest = await kvGet<WeightMap>('interest', {});
  const niche = nicheList(s);
  const trends = await getTrends(s, { interest, niche }).catch(() => ({ items: [] }));
  const feedTopics = Object.entries(interest).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([t]) => t);
  const hist = await kvGet<{ t: number; topics: string[] }[]>('topicHistory', []);
  const recentTopics = [...new Set(hist.filter((h) => Date.now() - h.t < 21 * 86_400_000).flatMap((h) => h.topics))].slice(0, 20);
  const [voice, examples] = await Promise.all([getVoice(), retrieveExamples(s, [s.niche, ...feedTopics].join(' '), 4)]);
  const { data, model } = await completeJSON<{ ideas: PostIdea[] }>(s, ideasPrompt({
    settings: s, voice, examples, feedTopics, recentTopics, count: 4,
    // Only trends that actually touch the user's niche — unrelated headlines produce off-topic ideas.
    trends: trends.items.filter((t) => (t.relevance ?? 0) >= 25).slice(0, 8),
  }));
  const ideas = (Array.isArray(data.ideas) ? data.ideas : [])
    .filter((i) => i && (i.body || i.hook))
    .map((i) => ({
      platform: (String(i.platform).toLowerCase().includes('x') ? 'x' : 'linkedin') as PostIdea['platform'],
      format: String(i.format || ''),
      topic: String(i.topic || ''),
      hook: String(i.hook || ''),
      body: scrubCliches(String(i.body || i.hook || '')),
      whyNow: String(i.whyNow || ''),
    }))
    .slice(0, 4);
  if (!ideas.length) throw new Error('The model did not return any ideas. Try again.');
  await db.suggestions.put({ key, createdAt: Date.now(), model, ideas });
  return { ideas, model };
}

// ---------- A post on a topic the user chose ----------

export interface CustomPostRequest { platform: 'linkedin' | 'x'; topic: string; details?: string; style: string; length: string }
export interface CustomPostResult extends CustomPostRequest { id: string; t: number; model: string; posts: Draft[] }

export async function customPost(req: CustomPostRequest, onPartial?: (posts: Draft[]) => void): Promise<CustomPostResult> {
  if (!req.topic.trim()) throw new Error('Give a topic first.');
  const s = await getSettings();
  const [voice, examples] = await Promise.all([getVoice(), retrieveExamples(s, `${req.topic} ${req.details || ''}`, 4)]);
  const { data, model } = await completeJSON<{ posts: Draft[] }>(s, {
    ...customPostPrompt({ settings: s, voice, examples, ...req }),
    purpose: 'quality',
    onText: onPartial && ((soFar) => { const items = partialItems(soFar); if (items.length) onPartial(items); }),
  });
  const posts = (Array.isArray(data.posts) ? data.posts : [])
    .filter((p) => p && typeof p.text === 'string' && p.text.trim())
    .map((p) => ({ angle: String(p.angle || 'Version'), text: scrubCliches(p.text.trim()) }))
    .slice(0, 3);
  if (!posts.length) throw new Error('The model did not return a post. Try again.');
  const result: CustomPostResult = { ...req, id: `${Date.now().toString(36)}`, t: Date.now(), model, posts };
  const history = await kvGet<CustomPostResult[]>('customPosts', []);
  await kvSet('customPosts', [result, ...history].slice(0, 12));
  return result;
}

// ---------- Memory export / import / forget ----------

export async function exportMemory() {
  const [posts, events, voice, edits, kv] = await Promise.all([
    db.posts.toArray(), db.events.toArray(), db.voice.toArray(), db.edits.toArray(), db.kv.toArray(),
  ]);
  const safeKv = kv.map((r) => (r.key === 'settings' ? { ...r, value: { ...(r.value as Settings), geminiKey: '' } } : r));
  return {
    app: 'frontrow', version: 1, exportedAt: new Date().toISOString(),
    posts, events, voice: voice.map(({ embedding: _e, ...v }) => v), edits, kv: safeKv,
  };
}

export async function importMemory(data: any) {
  if (data?.app !== 'frontrow') throw new Error('This file is not a Frontrow memory export.');
  await db.transaction('rw', [db.posts, db.events, db.voice, db.edits, db.kv], async () => {
    await db.posts.bulkPut(data.posts || []);
    await db.events.bulkPut((data.events || []).map(({ id: _i, ...e }: any) => e));
    await db.voice.bulkPut(data.voice || []);
    await db.edits.bulkPut((data.edits || []).map(({ id: _i, ...e }: any) => e));
    await db.kv.bulkPut(data.kv || []);
  });
}

export async function forgetEverything({ keepSettings = true } = {}) {
  const settings = keepSettings ? await db.kv.get('settings') : undefined;
  await Promise.all([db.posts.clear(), db.events.clear(), db.voice.clear(), db.edits.clear(), db.suggestions.clear(), db.kv.clear()]);
  if (settings) await db.kv.put(settings);
}

export async function setPaused(paused: boolean) {
  const s = await getSettings();
  await kvSet('settings', { ...s, paused });
}
