// Memory: learns from what the user does while browsing. Everything stays local.
import { db, kvGet, kvSet, type WeightMap } from './db';
import { extractTopics, textSimilarity, countEmoji, cosine, jaccard, tokenize, hashText } from './text';
import { completeJSON, embed } from './ai';
import { styleCardPrompt, voiceProfilePrompt } from './prompts';
import { rememberMyComment } from './results';
import type { EditPair, MemoryEvent, Platform, Settings, VoiceProfile, VoiceSample, DraftFeedback } from './types';

const DAY = 86_400_000;
const HALF_LIFE_DAYS = 21;

/** How strongly each signal says "I care about this". */
export const SIGNAL_WEIGHTS: Partial<Record<MemoryEvent['type'], number>> = {
  dwell: 1, skip: -0.3, expand: 2, like: 4, save: 4, repost: 5, comment: 6, copy: 5, insert: 5, open: 2, dismiss: -2,
};

export function signalValue(ev: Pick<MemoryEvent, 'type' | 'seconds'>): number {
  const base = SIGNAL_WEIGHTS[ev.type] ?? 0;
  return ev.type === 'dwell' ? base * Math.min(3, (ev.seconds || 0) / 4) : base;
}

const decay = (ageMs: number) => Math.pow(0.5, ageMs / (HALF_LIFE_DAYS * DAY));
const round2 = (x: number) => Math.round(x * 100) / 100;

async function bump(key: string, deltas: WeightMap) {
  const cur = await kvGet<WeightMap>(key, {});
  for (const [k, v] of Object.entries(deltas)) if (k) cur[k] = round2((cur[k] || 0) + v);
  await kvSet(key, cur);
}

/** Record an event and update profiles incrementally so the UI is live. */
export async function recordEvent(ev: Omit<MemoryEvent, 't'> & { t?: number }, s: Settings) {
  if (s.paused) return { paused: true };
  const event: MemoryEvent = { ...ev, t: ev.t ?? Date.now() };
  // The same comment sent twice (double click, slow site, retry) is one comment.
  if (event.type === 'comment' && event.text) {
    const recent = await db.events.where('t').above(event.t - 30 * 60_000).filter((e) => e.type === 'comment' && e.text === event.text).count();
    if (recent) return { duplicate: true };
  }
  await db.events.add(event);
  const v = signalValue(event);
  const post = event.postId ? await db.posts.get(event.postId) : undefined;
  if (v !== 0) {
    const topics = post?.topics || event.topics || [];
    const author = post?.author || event.author;
    if (topics.length) {
      const blocked = new Set(await kvGet<string[]>('blockedTopics', []));
      const deltas: WeightMap = {};
      for (const t of topics) if (!blocked.has(t)) deltas[t] = v / Math.sqrt(topics.length);
      await bump('interest', deltas);
    }
    if (author && v > 0) await bump('affinity', { [author]: v });
  }
  if (post && event.type === 'comment') await db.posts.update(post.id, { commented: true });
  if (post && event.type === 'dismiss') await db.posts.update(post.id, { dismissed: true });
  if (event.type === 'comment' && event.text) await learnFromOwnComment(event);
  if (event.type === 'thumbs_up' || event.type === 'thumbs_down' || event.type === 'rewrite') await learnFromFeedback(event);
  return { ok: true };
}

export const EMPTY_FEEDBACK: DraftFeedback = { liked: [], disliked: [], rewrites: {} };

/** 👍/👎 on a draft, or a rewrite button pressed: kept small and used in every comment prompt. */
async function learnFromFeedback(e: MemoryEvent) {
  const f = await kvGet<DraftFeedback>('draftFeedback', EMPTY_FEEDBACK);
  const item = { angle: e.angle || '', text: (e.text || '').slice(0, 400), t: e.t };
  if (e.type === 'thumbs_up' && item.text) {
    f.liked = [...f.liked.filter((x) => x.text !== item.text), item].slice(-20);
    f.disliked = f.disliked.filter((x) => x.text !== item.text);
  } else if (e.type === 'thumbs_down' && item.text) {
    f.disliked = [...f.disliked.filter((x) => x.text !== item.text), item].slice(-20);
    f.liked = f.liked.filter((x) => x.text !== item.text);
  } else if (e.type === 'rewrite' && e.angle && e.angle !== 'Polish') {
    f.rewrites[e.angle] = (f.rewrites[e.angle] || 0) + 1;
  }
  await kvSet('draftFeedback', f);
  await kvSet('styleDirty', true);
}

/** The user wrote a comment: save it as a voice sample, and learn from how they edited our draft. */
async function learnFromOwnComment(event: MemoryEvent) {
  await addVoiceSamples([{ platform: event.platform ?? 'linkedin', kind: 'comment', text: event.text!, source: event.url || '' }]);
  const copies = await db.events.where('t').above(Date.now() - 2 * 3_600_000).filter((e) => (e.type === 'copy' || e.type === 'insert') && !!e.text).toArray();
  // "Did it work?": remember the comment and which draft style it came from.
  await rememberMyComment(event, event.postId ? await db.posts.get(event.postId) : undefined, copies).catch(() => {});
  let best: MemoryEvent | null = null, bestSim = 0;
  for (const c of copies) {
    const sim = textSimilarity(c.text, event.text);
    if (sim > bestSim) { best = c; bestSim = sim; }
  }
  if (best && bestSim > 0.25 && best.text!.trim() !== event.text!.trim()) {
    await db.edits.add({ t: Date.now(), platform: event.platform, draft: best.text!, final: event.text!, similarity: bestSim });
    await kvSet('voiceDirty', true);
    await kvSet('styleDirty', true);
  }
}

export async function addVoiceSamples(samples: { platform: Platform; kind: 'post' | 'comment'; text: string; source?: string; t?: number; posted?: boolean }[]) {
  const rows: VoiceSample[] = [];
  for (const s of samples) {
    const text = s.text.trim();
    if (text.length < 15) continue;
    const id = `${s.platform}:${hashText(text)}`;
    if (rows.some((r) => r.id === id)) continue;
    const prev = await db.voice.get(id);
    if (prev) {
      // Already saved (e.g. from a profile import): now we know when it was actually posted.
      if (s.posted && !prev.posted) await db.voice.update(id, { posted: true, t: s.t ?? prev.t });
      continue;
    }
    rows.push({ id, platform: s.platform, kind: s.kind, text, t: s.t ?? Date.now(), source: s.source || '', topics: extractTopics(text, 6), ...(s.posted ? { posted: true } : {}) });
  }
  if (!rows.length) return 0;
  await db.voice.bulkPut(rows);
  await kvSet('voiceDirty', true);
  await kvSet('styleDirty', true);
  await kvSet('brandDirty', true);
  const posts = rows.filter((r) => r.kind === 'post');
  if (posts.length) {
    const hist = await kvGet<{ t: number; topics: string[]; platform: Platform }[]>('topicHistory', []);
    for (const p of posts) hist.push({ t: p.t, topics: p.topics, platform: p.platform });
    await kvSet('topicHistory', hist.slice(-300));
  }
  return rows.length;
}

/** Writing samples most similar to `text`: embeddings when available, keyword overlap otherwise. */
/**
 * Your writing samples closest to a text. Matched by shared words at request time: loading the
 * embedding model here would push the big writing model out of memory on a 16 GB Mac (Ollama keeps
 * one large model loaded), adding a reload to every draft.
 */
export async function retrieveExamples(_s: Settings, text: string, k = 4) {
  const voice = await db.voice.toArray();
  if (!voice.length) return [];
  const qTok = tokenize(text);
  const ranked = voice
    .map((v) => ({ v, s: jaccard(qTok, tokenize(v.text)) }))
    .sort((a, b) => b.s - a.s)
    .map((x) => x.v);
  const picked = ranked.slice(0, k);
  const latest = [...voice].sort((a, b) => b.t - a.t)[0];
  if (latest && !picked.includes(latest)) picked[Math.max(0, picked.length - 1)] = latest;
  return picked.map(({ embedding: _e, ...rest }) => rest);
}

/** Style rules from edit history; works with no model. */
export function heuristicRules(edits: Pick<EditPair, 'draft' | 'final'>[]): string[] {
  if (edits.length < 2) return [];
  const rules: string[] = [];
  const ratio = edits.reduce((s, e) => s + e.final.length / Math.max(1, e.draft.length), 0) / edits.length;
  if (ratio < 0.8) rules.push('Keep it shorter — they usually cut drafts down.');
  if (ratio > 1.25) rules.push('Add a concrete detail — they tend to expand drafts.');
  const eD = edits.reduce((s, e) => s + countEmoji(e.draft), 0);
  const eF = edits.reduce((s, e) => s + countEmoji(e.final), 0);
  if (eD > 0 && eF < eD / 2) rules.push('Avoid emoji.');
  const xD = edits.filter((e) => e.draft.includes('!')).length;
  const xF = edits.filter((e) => e.final.includes('!')).length;
  if (xD > xF + 1) rules.push('Avoid exclamation marks.');
  if (edits.filter((e) => /\?\s*$/.test(e.final.trim())).length / edits.length > 0.5) rules.push('End with a question.');
  return rules;
}

export const EMPTY_VOICE: VoiceProfile = { profile: '', rules: [], userRules: [], autoRules: [] };

/** Daily job: rebuild profiles from the event log with decay, prune old data, refresh voice. */
export async function consolidate(s: Settings, { force = false } = {}) {
  const now = Date.now();
  const retention = (s.retentionDays || 90) * DAY;
  const events = await db.events.where('t').above(now - retention).toArray();
  const ids = [...new Set(events.map((e) => e.postId).filter(Boolean))] as string[];
  const posts = new Map((await db.posts.bulkGet(ids)).filter(Boolean).map((p) => [p!.id, p!]));
  const blockedTopics = new Set(await kvGet<string[]>('blockedTopics', []));
  const blockedAuthors = new Set(await kvGet<string[]>('blockedAuthors', []));
  const pinned = await kvGet<WeightMap>('pinnedInterest', {});

  const interest: WeightMap = {}, affinity: WeightMap = {};
  for (const e of events) {
    const v = signalValue(e) * decay(now - e.t);
    if (!v) continue;
    const p = e.postId ? posts.get(e.postId) : undefined;
    const topics = p?.topics || e.topics || [];
    for (const t of topics) if (!blockedTopics.has(t)) interest[t] = (interest[t] || 0) + v / Math.sqrt(topics.length);
    const a = p?.author || e.author;
    if (a && v > 0 && !blockedAuthors.has(a)) affinity[a] = (affinity[a] || 0) + v;
  }
  for (const [t, w] of Object.entries(pinned)) interest[t] = (interest[t] || 0) + w;
  const top = (o: WeightMap, n: number) => Object.fromEntries(
    Object.entries(o).filter(([, v]) => Math.abs(v) >= 0.2).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => [k, round2(v)]));
  await kvSet('interest', top(interest, 300));
  await kvSet('affinity', top(affinity, 300));

  const prunedEvents = await db.events.where('t').below(now - retention).delete();
  const prunedPosts = await db.posts.where('lastSeen').below(now - 30 * DAY).filter((p) => !p.commented).delete();

  const edits = await db.edits.orderBy('t').reverse().limit(30).toArray();
  const voice = { ...EMPTY_VOICE, ...(await kvGet<VoiceProfile>('voiceProfile', EMPTY_VOICE)) };
  voice.autoRules = heuristicRules(edits);
  let voiceError: string | null = null;
  if (force || (await kvGet('voiceDirty', false))) {
    const samples = await db.voice.orderBy('t').reverse().limit(20).toArray();
    if (samples.length >= 3) {
      try {
        const { data } = await completeJSON(s, { ...voiceProfilePrompt({ samples, edits: edits.slice(0, 10) }), temperature: 0.3, priority: 'background' });
        if (data.profile) voice.profile = String(data.profile);
        if (Array.isArray(data.rules)) voice.rules = data.rules.map(String).slice(0, 8);
        voice.updatedAt = now;
        await kvSet('voiceDirty', false);
        await kvSet('styleDirty', true);
      } catch (e: any) {
        voiceError = e.message;
      }
    } else {
      voiceError = 'Need at least 3 of your own posts or comments to learn your voice.';
    }
  }
  await kvSet('voiceProfile', voice);
  await kvSet('lastConsolidation', now);
  return { prunedEvents, prunedPosts, voiceError };
}

/** Voice as used in prompts: your own rules win, then learned, then heuristic. */
export async function getVoice() {
  const v = { ...EMPTY_VOICE, ...(await kvGet<VoiceProfile>('voiceProfile', EMPTY_VOICE)) };
  const card = (await kvGet<{ text: string; t: number } | null>('styleCard', null))?.text;
  return { ...v, rules: [...new Set([...v.userRules, ...v.rules, ...v.autoRules])].slice(0, 12), card };
}

/**
 * The style card: a ~70-word summary of how you write (profile, rules, liked/rejected drafts, rewrite
 * habits, samples). Reply prompts use it instead of all of that, so they're much shorter and faster.
 * Rebuilt in the background when something changed, at most once a day otherwise.
 */
export async function refreshStyleCard(s: Settings, { force = false } = {}) {
  const cur = await kvGet<{ text: string; t: number } | null>('styleCard', null);
  const dirty = await kvGet('styleDirty', true);
  if (!force && cur && !dirty && Date.now() - cur.t < 86_400_000) return cur.text;
  const v = { ...EMPTY_VOICE, ...(await kvGet<VoiceProfile>('voiceProfile', EMPTY_VOICE)) };
  const f = await kvGet<DraftFeedback>('draftFeedback', EMPTY_FEEDBACK);
  const samples = (await db.voice.toArray()).sort((a, b) => b.t - a.t).slice(0, 4).map((x) => x.text);
  const rules = [...new Set([...v.userRules, ...v.rules, ...v.autoRules])].slice(0, 12);
  if (!v.profile && !rules.length && !f.liked.length && !f.disliked.length && samples.length < 2) return cur?.text; // nothing to learn from yet
  const total = Object.values(f.rewrites).reduce((a, b) => a + b, 0);
  const habits = Object.entries(f.rewrites).filter(([, n]) => n >= 3 && n / Math.max(total, 1) >= 0.25).map(([k]) => `Often asks for: ${k}`);
  const { data } = await completeJSON(s, {
    ...styleCardPrompt({ profile: v.profile, rules, liked: f.liked.slice(-4).map((x) => x.text), disliked: f.disliked.slice(-4).map((x) => x.text), habits, samples }),
    purpose: 'fast', priority: 'background', maxTokens: 180, temperature: 0.2,
  });
  // Small models often return the card as fields ({tone, length, avoid...}): turn those into short sentences.
  const raw = data?.card ?? data;
  const flat = typeof raw === 'string' ? raw
    : raw && typeof raw === 'object'
      ? Object.entries(raw).map(([k, v]) => `${k.charAt(0).toUpperCase()}${k.slice(1)}: ${Array.isArray(v) ? v.join(', ') : String(v)}.`).join(' ')
      : '';
  const text = flat.replace(/\.\./g, '.').replace(/\s+/g, ' ').trim().split(/\s+/).slice(0, 90).join(' ');
  if (!text) return cur?.text;
  await kvSet('styleCard', { text, t: Date.now() });
  await kvSet('styleDirty', false);
  return text;
}
