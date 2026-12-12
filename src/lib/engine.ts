// The app's core operations, shared by the background worker and the dashboard.
import { db, kvGet, kvSet, type WeightMap } from './db';
import { DEFAULT_SETTINGS, getSettings, nicheList, linkedinSlug, saveSettings, xHandle } from './settings';
import { dropEchoes, dropNewClaims, dropUnknownCodes, leakedTerms, stripTerms, lightFix, meaningKept, extractTopics, hashText, humanizeComment, humanizePost, jaccard, tokenize } from './text';
import { scorePost } from './scoring';
import { aiBusy, completeJSON, partialItems } from './ai';
import { commentAngles, commentPrompt, customPostPrompt, ideasPrompt, profileSetupPrompt, rewritePrompt, type RewriteAction } from './prompts';
import { EMPTY_FEEDBACK, addVoiceSamples, getVoice, recordEvent, retrieveExamples } from './memory';
import { getTrends } from './trends';
import { whatWorksLine, type MyComment } from './results';
import { parseTone, toneFromText, tonePrompt, type Tone, type ToneRead } from './tone';
import { claimQuery, findSources, judgeClaim, looksFactual, type FactCheck } from './factcheck';
import type { Draft, DraftFeedback, HumanComment, OwnProfile, PostIdea, ProfileSuggestion, ScrapedPost, Settings, StoredPost } from './types';
import {
  addBrandSuggestions, brandAngle, brandLearnPrompt, brandText, connectionTargets, fillEmptyBrand, getBrand, matchesTarget,
  parseBrandLearn, xFunny, brandBlock, type Brand, type BrandField, type BrandLearned,
} from './brand';
import { professionById } from './professions';

export interface ScoreResult { score: number; reasons: string[]; hot: boolean; mine: boolean; /** You've commented on it: the page reports how your comment is doing. */ commented?: boolean }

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
    targets: connectionTargets(await getBrand()),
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
    out[p.id] = { score: row.score, reasons, hot: !mine && score >= s.hotThreshold, mine, commented: !!row.commented };
    if (mine && !s.paused) mineSamples.push({ platform: p.platform, kind: 'post', text: p.text, source: p.url, t: p.postedAt ?? now, posted: p.postedAt != null });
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
const COMMENT_PROMPT_V = 9;
interface InFlight { promise: Promise<CommentResult>; listeners: Set<Partial>; last: Draft[]; background: boolean; ctrl: AbortController }
const inFlight = new Map<string, InFlight>();
let lastInteractive = 0;

// Distinctive words from the prompt's examples: a draft using them (when the post doesn't) copied the example.
const EXAMPLE_WORDS = /\b(onboarding|third rewrite|vlookup|excel|pivot tables?|pitch deck|something\.ai|valuation|investors hate|smoke alarm|loyal fan|cook(?:ing)?)\b/i;
export function copiesExample(draft: string, postText: string) {
  const m = draft.match(EXAMPLE_WORDS);
  return !!m && !postText.toLowerCase().includes(m[0].toLowerCase());
}

/** When a waiting viewer goes away, stop the drafts if nobody else is waiting for them. */
function cancelWith(entry: InFlight, signal?: AbortSignal, listener?: Partial) {
  signal?.addEventListener('abort', () => {
    if (listener) entry.listeners.delete(listener);
    if (!entry.listeners.size) entry.ctrl.abort();
  }, { once: true });
}

/**
 * The drafts in whatever shape a small model returned them: the reply under another key
 * ({"angle":"Short","you":"..."}), the reply in "angle" ({"angle":"Coffee number 5, maybe?"}),
 * or a draft left outside the array ({"drafts":[...],"angle":"Answer","text":"..."}).
 */
export function draftsFrom(data: any, angles: string[] = []): { angle?: string; text?: string }[] {
  if (!data || typeof data !== 'object') return [];
  const list: any[] = Array.isArray(data.drafts) ? [...data.drafts] : Array.isArray(data) ? [...data] : [];
  if (typeof data.text === 'string' && data.text.trim()) list.push({ angle: data.angle, text: data.text });
  const known = new Set(angles.map((a) => a.toLowerCase()));
  return list.filter((d) => d && typeof d === 'object').map((d) => {
    if (typeof d.text === 'string' && d.text.trim()) return { angle: d.angle, text: d.text };
    const other = Object.entries(d).filter(([k, v]) => k !== 'angle' && typeof v === 'string' && v.trim().length > 3).map(([k, v]) => [k, String(v)] as const);
    // The reply as a value under an odd key, or the reply written as the key itself.
    const best = other.sort((a, b) => b[1].length - a[1].length)[0];
    const asKey = Object.keys(d).filter((k) => k !== 'angle' && k.split(' ').length >= 4).sort((a, b) => b.length - a.length)[0];
    if (best && best[1].split(' ').length >= 3) return { angle: d.angle, text: best[1] };
    if (asKey) return { angle: d.angle, text: asKey };
    if (typeof d.angle === 'string' && !known.has(d.angle.toLowerCase()) && d.angle.split(' ').length >= 3) return { angle: '', text: d.angle };
    return {};
  });
}

export function cleanDrafts(raw: { angle?: string; text?: string }[], angles: string[] = []): Draft[] {
  return raw
    // Small models sometimes put the reply in "angle" and leave "text" empty: recover it.
    .map((d, i) => (d && !String(d.text ?? '').trim() && String(d.angle ?? '').length > 25 && !angles.includes(String(d.angle))
      ? { angle: angles[i] || 'Draft', text: String(d.angle) } : d))
    // ...or mangle the label ("1", "Draft"): use the style we asked for in that position.
    .map((d, i) => (d && angles[i] && !angles.includes(String(d.angle)) ? { ...d, angle: angles[i] } : d))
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

export interface CommentResult { drafts: Draft[]; model: string; usedComments?: number; complete?: boolean; tone?: Tone }

// Joke, sarcasm or serious: decided once per post before drafting.
const toneCache = new Map<string, ToneRead>();
async function toneFor(s: Settings, post: Pick<StoredPost, 'id' | 'text'>, signal?: AbortSignal): Promise<ToneRead> {
  const hit = toneCache.get(post.id);
  if (hit) return hit;
  let read = toneFromText(post.text);
  if (!read.sure) {
    // Short post with no clear signal: one tiny question to the model (a second or two).
    try {
      const { data } = await completeJSON(s, { ...tonePrompt(post.text), purpose: 'fast', maxTokens: 40, temperature: 0, signal });
      read = parseTone(data);
    } catch { read = { tone: 'serious', sure: false }; }
  }
  toneCache.set(post.id, read);
  if (toneCache.size > 300) toneCache.delete(toneCache.keys().next().value!);
  return read;
}

/**
 * Comment drafts. `quick` (default) writes the two best replies fast; `more` adds the other angles
 * to what's cached. Background calls (draft-ahead) give way to anything you ask for.
 */
export async function suggestComments(postId: string, { regenerate = false, post: given, onPartial, background = false, mode = 'quick', signal }: {
  regenerate?: boolean; post?: ScrapedPost; onPartial?: Partial; background?: boolean; mode?: 'quick' | 'more';
  /** You closed the panel or moved on: stop, unless someone else is still waiting for the same drafts. */
  signal?: AbortSignal;
} = {}): Promise<CommentResult> {
  const key = `comment:${postId}`;
  const flightKey = `${key}:${mode}`;
  if (!background) lastInteractive = Date.now();
  const cached = await db.suggestions.get(key);
  const fresh = cached?.drafts?.length && cached.v === COMMENT_PROMPT_V ? cached : undefined;

  if (mode === 'quick' && !regenerate) {
    if (fresh) return { drafts: fresh.drafts!, model: fresh.model, usedComments: fresh.usedComments ?? 0, complete: !!fresh.complete, tone: fresh.tone };
    const running = inFlight.get(flightKey);
    if (running) {
      // Join it (often started by draft-ahead) and see its words as they arrive.
      if (onPartial) { running.listeners.add(onPartial); if (running.last.length) onPartial(running.last); }
      running.background = running.background && background;
      cancelWith(running, signal, onPartial);
      return running.promise.finally(() => onPartial && running.listeners.delete(onPartial));
    }
  }
  if (mode === 'more') {
    if (fresh?.complete) return { drafts: fresh.drafts!, model: fresh.model, usedComments: fresh.usedComments ?? 0, complete: true, tone: fresh.tone };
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
    const [voice, examples, humanExamples, feedback, mine, brand] = await Promise.all([
      getVoice(), retrieveExamples(s, post.text, 6), humanExamplesFor(post), kvGet<DraftFeedback>('draftFeedback', EMPTY_FEEDBACK),
      kvGet<MyComment[]>('myComments', []), getBrand(),
    ]);
    const whatWorks = whatWorksLine(mine.filter((c) => c.platform === post.platform));
    const tone = await toneFor(s, { id: postId, text: post.text }, entry.ctrl.signal);
    const avoid = offTopicTerms(s, voice, examples, `${post.text} ${(post.comments || []).map((c) => c.text).join(' ')}`, brand);
    // Your brand: is the author someone you want a relationship with, and does the post touch your pillars?
    const target = matchesTarget(`${post.author || ''} ${post.authorHeadline || ''}`, connectionTargets(brand));
    const angle = brandAngle(brand, post.text);
    const { data, model } = await completeJSON<{ drafts: Draft[] }>(s, {
      ...commentPrompt({ settings: s, voice, examples, post, humanExamples, mode, already: base, feedback, whatWorks, tone, avoid, brand, target, angle }),
      // Always the comment model, also for draft-ahead: on a 16 GB Mac Ollama holds only one large
      // model, so drafting ahead with a different one would evict the model you're about to need.
      purpose: 'fast',
      signal: entry.ctrl.signal,
      priority: background ? 'background' : 'user',
      // Short replies only: 2 (or 3) of them, so the model can't keep the GPU busy rambling.
      maxTokens: mode === 'more' ? 360 : 260,
      // A bit more randomness than the default: low temperature is what makes every draft come out the same shape.
      temperature: 0.75,
      onText: (soFar) => {
        const items = partialItems(soFar);
        if (!items.length) return;
        entry.last = [...base, ...items.map((d) => ({ angle: d.angle, text: d.text }))];
        entry.listeners.forEach((l) => l(entry.last));
      },
    });
    const sources = `${post.text} ${(post.comments || []).map((c) => c.text).join(' ')} ${s.niche} ${s.goals} ${s.audience} ${s.name} ${brandText(brand)}`;
    const angles = commentAngles(post.platform, post.text, mode, tone.tone, { onBrand: !!angle, xFunny: xFunny(brand) });
    const usable = (d: any) => cleanDrafts(draftsFrom(d, angles), angles)
      .map((x) => ({ ...x, text: stripTerms(dropUnknownCodes(x.text, sources), avoid) }))
      .filter((x) => !copiesExample(x.text, post.text))
      .filter((x) => x.text.length > 3);
    let added = usable(data);
    // The small model sometimes garbles one reply, or writes one the safety checks have to drop.
    // Ask once more for the styles still missing, so you get the full set instead of one.
    const missing = angles.filter((a) => !added.some((d) => d.angle === a));
    if (missing.length && added.length < angles.length && !entry.ctrl.signal.aborted) {
      try {
        const retry = await completeJSON<{ drafts: Draft[] }>(s, {
          ...commentPrompt({ settings: s, voice, examples, post, humanExamples, mode, already: [...base, ...added], feedback, whatWorks, tone, avoid, brand, target, angle }),
          purpose: 'fast', signal: entry.ctrl.signal, priority: background ? 'background' : 'user', maxTokens: 200, temperature: 0.6,
        });
        const more = usable(retry.data).filter((d) => !added.some((a) => a.angle === d.angle || a.text === d.text));
        added = [...added, ...more.map((d, i) => (angles.includes(d.angle) ? d : { ...d, angle: missing[i] || d.angle }))].slice(0, angles.length);
      } catch (e) { if (entry.ctrl.signal.aborted) throw e; }
    }
    if (!added.length) throw new Error('The model did not return any drafts. Try again.');
    const drafts = [...base, ...added].slice(0, 6);
    const usedComments = post.comments?.length ?? 0;
    const complete = mode === 'more';
    await db.suggestions.put({ key, createdAt: Date.now(), model, drafts, usedComments, v: COMMENT_PROMPT_V, complete, tone: tone.tone });
    return { drafts, model, usedComments, complete, tone: tone.tone };
  })();
  inFlight.set(flightKey, entry);
  cancelWith(entry, signal, onPartial);
  try {
    return await entry.promise;
  } finally {
    if (inFlight.get(flightKey) === entry) inFlight.delete(flightKey);
  }
}

// ---------- Rewrite a draft (Shorter, Warmer...) or polish your own reply ----------

export interface RewriteRequest { text: string; action: RewriteAction; postId?: string; post?: ScrapedPost; platform?: 'linkedin' | 'x' }

export async function rewriteComment(req: RewriteRequest, onPartial?: (items: Draft[]) => void, signal?: AbortSignal): Promise<{ text: string; model: string; options?: Draft[]; check?: FactCheck }> {
  if (!req.text.trim()) throw new Error(req.action === 'Polish' ? 'Type your reply first.' : 'Nothing to rewrite.');
  lastInteractive = Date.now();
  for (const [k, f] of inFlight) if (f.background) { f.ctrl.abort(); prefetchQueue.unshift(k.slice('comment:'.length, k.lastIndexOf(':'))); }
  const s = await getSettings();
  const post = (req.postId ? await db.posts.get(req.postId) : undefined) ?? req.post;
  const [voice, brand] = await Promise.all([getVoice(), getBrand()]);
  // Your own reply states a fact? Look it up first (Wikipedia, Hacker News) so the polish is accurate.
  const checking = req.action === 'Polish' && s.factCheck && looksFactual(req.text);
  const evidence = checking ? await findSources(req.text) : [];
  const avoid = offTopicTerms(s, voice, [], `${req.text} ${post?.text || ''}`, brand);
  // The verdict is decided in code from the source sentences; the model only writes the reply.
  const judged = checking ? judgeClaim(req.text, evidence) : undefined;
  const { data, model } = await completeJSON<{ drafts: Draft[] }>(s, {
    ...rewritePrompt({
      settings: s, voice, text: req.text, action: req.action, post,
      sources: judged?.best ? [judged.best] : evidence.length ? evidence.slice(0, 1) : undefined,
      verdict: judged?.verdict,
      avoid,
      brand,
      tone: post ? (toneCache.get(post.id) ?? toneFromText(post.text)).tone : undefined,
    }),
    purpose: 'fast',
    signal,
    maxTokens: req.action === 'Polish' ? 320 : 220,
    // A fact-based reply should be steady, not creative.
    ...(judged ? { temperature: 0.2 } : {}),
    onText: onPartial && ((soFar) => {
      const items = partialItems(soFar);
      if (!items[0]?.text) return;
      onPartial(req.action === 'Question' ? [{ angle: 'Question', text: `${req.text.trim()} ${items[0].text}` }] : items);
    }),
  });
  const raw = String((Array.isArray(data.drafts) ? data.drafts[0]?.text : (data as any).text) || '').trim();
  const sources = `${req.text} ${post?.text || ''} ${s.niche} ${s.goals} ${s.audience} ${s.name} ${brandText(brand)} ${evidence.map((e) => e.snippet).join(' ')}`;
  let text: string;
  if (req.action === 'Polish') {
    // Clear + Engaging from the model (each must keep your meaning and invent nothing about you),
    // then Light touch: your own words, fixed in code.
    const got = Array.isArray(data.drafts) ? data.drafts : [];
    const pick = (re: RegExp, i: number) => String(got.find((d) => re.test(String(d?.angle)))?.text ?? got[i]?.text ?? '').trim();
    const guard = (t: string, minMeaning: number) => {
      const out = stripTerms(dropNewClaims(dropEchoes(dropUnknownCodes(humanizeComment(t), sources), post?.text || ''), req.text), avoid);
      return out && meaningKept(req.text, out) >= minMeaning ? out : '';
    };
    let improved = guard(pick(/clear|improv/i, 0), 0.5);
    let engaging = guard(pick(/engag/i, 1), 0.34);
    if (judged && judged.verdict !== 'unknown' && judged.verdict !== 'supported') {
      // The sources disagree: suggest the sourced fact instead of repeating the claim.
      improved = `Small correction: ${judged.note.replace(/^(The|A|An|In|On|Since) /, (w) => w.toLowerCase())}`;
      engaging = '';
    } else if (judged?.verdict === 'supported' && (!improved || !/[.!?)"']$/.test(improved.trim()))) {
      improved = judged.note; // the rewrite got filtered away or came back unfinished
    } else if (judged?.verdict === 'unknown') {
      // Can't verify: the rewrite must still say what they said (keep their key terms), or use their words.
      const terms = tokenize(claimQuery(req.text));
      const kept = terms.filter((t) => improved.toLowerCase().includes(t)).length;
      if (!improved || kept < Math.ceil(terms.length * 0.66)) improved = lightFix(req.text);
    }
    if (!improved && engaging) { improved = engaging; engaging = ''; }
    const light = lightFix(req.text);
    const seen = new Set<string>();
    const options = ([
      improved && { angle: 'Clear', text: improved },
      engaging && { angle: 'Engaging', text: engaging },
      { angle: 'Light touch', text: light },
    ].filter(Boolean) as Draft[]).filter((o) => { const k = o.text.toLowerCase(); return !seen.has(k) && seen.add(k); });
    if (!s.paused) await recordEvent({ type: 'rewrite', angle: 'Polish', postId: req.postId, platform: post?.platform ?? req.platform }, s);
    // Only show a check when the sources actually said something; "couldn't verify" is just noise.
    const check: FactCheck | undefined = judged && judged.verdict !== 'unknown' ? { verdict: judged.verdict, note: judged.note, sources: evidence } : undefined;
    return { text: options[0].text, model, options, check };
  } else if (req.action === 'Question') {
    // The model writes only the question; your reply is kept exactly.
    const q = stripTerms(dropUnknownCodes(humanizeComment(raw), sources), avoid);
    text = q ? `${req.text.trim().replace(/\s+$/, '')} ${q}` : '';
  } else {
    text = stripTerms(dropUnknownCodes(humanizeComment(raw), sources), avoid);
    if (req.action === 'Shorter' && text.length >= req.text.trim().length * 0.9) {
      // The model didn't shorten it: keep the first sentence of the original instead.
      const first = req.text.trim().split(/(?<=[.!?])\s+/)[0];
      text = first.length < req.text.trim().length ? first : text;
    }
  }
  if (!text) throw new Error('The model did not return a rewrite. Try again.');
  if (!s.paused) await recordEvent({ type: 'rewrite', angle: req.action, postId: req.postId, platform: post?.platform ?? req.platform }, s);
  return { text, model };
}

// Draft-ahead (off by default): only when you've been idle a while, for the very best posts, and
// rarely, so the model isn't competing with you or with Chrome for the GPU.
const prefetchQueue: string[] = [];
let prefetching = false;
let lastActivity = 0;
const prefetchedAt: number[] = [];
const IDLE_MS = 20_000, MAX_PER_10_MIN = 2, MIN_SCORE = 75;

/** Called whenever you're active on LinkedIn/X (scrolling, clicking). */
export function noteActivity() { lastActivity = Date.now(); }
/** Milliseconds since you were last active on LinkedIn/X. */
export const idleFor = () => Date.now() - lastActivity;

export async function prefetchHot(results: Record<string, ScoreResult>) {
  const s = await getSettings();
  if (!s.draftAhead || s.paused) return;
  const best = Object.entries(results).filter(([, r]) => r.hot && !r.mine && r.score >= MIN_SCORE).sort((a, b) => b[1].score - a[1].score).map(([id]) => id);
  for (const id of best) {
    if (prefetchQueue.includes(id) || inFlight.has(`comment:${id}:quick`)) continue;
    if ((await db.suggestions.get(`comment:${id}`))?.v === COMMENT_PROMPT_V) continue;
    prefetchQueue.push(id);
  }
  prefetchQueue.splice(MAX_PER_10_MIN); // the feed moves on; only the newest best ones matter
  if (!prefetching) runPrefetch();
}

async function runPrefetch() {
  prefetching = true;
  try {
    while (prefetchQueue.length) {
      // Wait until you've stopped scrolling for a while and nothing else needs the model.
      const recent = () => prefetchedAt.filter((t) => Date.now() - t < 600_000).length;
      while (Date.now() - lastActivity < IDLE_MS || aiBusy() || recent() >= MAX_PER_10_MIN) {
        if (!prefetchQueue.length) return;
        await new Promise((r) => setTimeout(r, 3000));
      }
      const id = prefetchQueue.shift()!;
      prefetchedAt.push(Date.now());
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

/** Today's post ideas. `auto` = written without you asking (dashboard opened): it gives way to anything you ask for. */
export async function postIdeas({ regenerate = false, auto = false } = {}): Promise<{ ideas: PostIdea[]; model: string }> {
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
  const [voice, examples, brand] = await Promise.all([getVoice(), retrieveExamples(s, [s.niche, ...feedTopics].join(' '), 4), getBrand()]);
  const { data, model } = await completeJSON<{ ideas: PostIdea[] }>(s, {
    ...ideasPrompt({
      settings: s, voice, examples, feedTopics, recentTopics, count: 4, brand,
      // Only trends that actually touch the user's niche — unrelated headlines produce off-topic ideas.
      trends: trends.items.filter((t) => (t.relevance ?? 0) >= 25).slice(0, 8),
    }),
    purpose: 'quality',
    priority: auto ? 'background' : 'user',
    maxTokens: 1600,
  });
  const ideas = (Array.isArray(data.ideas) ? data.ideas : [])
    .filter((i) => i && (i.body || i.hook))
    .map((i) => ({
      platform: (String(i.platform).toLowerCase().includes('x') ? 'x' : 'linkedin') as PostIdea['platform'],
      format: String(i.format || ''),
      topic: String(i.topic || ''),
      hook: String(i.hook || ''),
      body: humanizePost(String(i.body || i.hook || '')),
      whyNow: String(i.whyNow || ''),
      ...(i.pillar ? { pillar: String(i.pillar).slice(0, 60) } : {}),
    }))
    .slice(0, 4);
  if (!ideas.length) throw new Error('The model did not return any ideas. Try again.');
  await db.suggestions.put({ key, createdAt: Date.now(), model, ideas });
  return { ideas, model };
}

// ---------- Keep their other topics out ----------

/** Everything about the person that goes into prompts: niche, goals, voice and past writing. */
function backgroundOf(s: Settings, voice: { profile?: string; card?: string; rules?: string[] }, examples: { text: string }[] = [], brand?: Brand) {
  // Your brand's story names your products and companies: kept out of drafts on posts that don't mention them (no plugs).
  return [s.niche, s.goals, s.audience, voice.profile, voice.card, ...(voice.rules || []), ...examples.map((e) => e.text), brand?.story].filter(Boolean).join('\n');
}

/** Their background terms (x402, agentic commerce...) that this context never mentions. */
export function offTopicTerms(s: Settings, voice: Parameters<typeof backgroundOf>[1], examples: { text: string }[], context: string, brand?: Brand) {
  return leakedTerms(backgroundOf(s, voice, examples, brand), context, s.niche);
}

// ---------- A post on a topic the user chose ----------

export interface CustomPostRequest { platform: 'linkedin' | 'x'; topic: string; details?: string; style: string; length: string }
export interface CustomPostResult extends CustomPostRequest { id: string; t: number; model: string; posts: Draft[] }

export async function customPost(req: CustomPostRequest, onPartial?: (posts: Draft[]) => void, signal?: AbortSignal): Promise<CustomPostResult> {
  if (!req.topic.trim()) throw new Error('Give a topic first.');
  const s = await getSettings();
  const [voice, examples, brand] = await Promise.all([getVoice(), retrieveExamples(s, `${req.topic} ${req.details || ''}`, 4), getBrand()]);
  const avoid = offTopicTerms(s, voice, examples, `${req.topic} ${req.details || ''}`, brand);
  const { data, model } = await completeJSON<{ posts: Draft[] }>(s, {
    ...customPostPrompt({ settings: s, voice, examples, ...req, avoid, brand }),
    purpose: 'quality',
    signal,
    maxTokens: 1400,
    onText: onPartial && ((soFar) => { const items = partialItems(soFar); if (items.length) onPartial(items); }),
  });
  const posts = (Array.isArray(data.posts) ? data.posts : [])
    .filter((p) => p && typeof p.text === 'string' && p.text.trim())
    .map((p) => ({ angle: String(p.angle || 'Version'), text: stripTerms(humanizePost(p.text.trim()), avoid) }))
    .filter((p) => p.text.length > 20)
    .slice(0, 3);
  if (!posts.length) throw new Error('The model did not return a usable post. Try again, or add more details.');
  const result: CustomPostResult = { ...req, id: `${Date.now().toString(36)}`, t: Date.now(), model, posts };
  const history = await kvGet<CustomPostResult[]>('customPosts', []);
  await kvSet('customPosts', [result, ...history].slice(0, 12));
  return result;
}

// ---------- Set up from your own profile ----------

/**
 * You opened your own profile and asked Frontrow to learn from it: keep your posts as voice samples,
 * suggest niche/audience/goals/tone, fill the fields that are empty, and keep the rest as suggestions.
 */
export async function importProfile(p: OwnProfile): Promise<{ added: number; filled: string[]; suggested: string[] }> {
  const s = await getSettings();
  const added = await addVoiceSamples(p.posts.map((text) => ({ platform: p.platform, kind: 'post' as const, text, source: p.url })));
  let ai: { niche?: string; audience?: string; goals?: string; tone?: string } = {};
  const brandFilled: BrandField[] = [];
  try {
    const { data } = await completeJSON(s, { ...profileSetupPrompt(p), purpose: 'fast', maxTokens: 480, temperature: 0.2 });
    const clean = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max) || undefined;
    const lines = (v: unknown, max: number) => (Array.isArray(v) ? v.join('\n') : String(v ?? '')).split(/\n+/).map((x) => x.trim()).filter(Boolean).join('\n').slice(0, max) || undefined;
    ai = { niche: clean(data?.niche, 160), audience: clean(data?.audience, 120), goals: clean(data?.goals, 120), tone: clean(data?.tone, 60) };
    // Your brand: fill the empty fields, keep the rest as suggestions on the Brand page.
    const proposals: { [K in BrandField]?: string } = {
      positioning: clean(data?.positioning, 200), story: clean(data?.story, 500), pillars: lines(data?.pillars, 300), connections: clean(data?.connections, 200),
      profession: professionById(String(data?.profession ?? '').trim().toLowerCase())?.id,
    };
    for (const k of Object.keys(proposals) as BrandField[]) if (!proposals[k]) delete proposals[k];
    brandFilled.push(...await fillEmptyBrand(proposals));
    const rest = Object.fromEntries(Object.entries(proposals).filter(([k]) => !brandFilled.includes(k as BrandField)));
    await addBrandSuggestions(rest, 'profile');
  } catch { /* no model: still save posts and identity */ }
  const firstName = p.name.split(/\s+/)[0];
  const suggestion: ProfileSuggestion = {
    platform: p.platform, t: Date.now(), name: firstName, ...ai,
    ...(p.platform === 'linkedin' ? { linkedinUrl: p.url } : { xHandle: p.handle ? `@${p.handle}` : undefined }),
  };
  // Fill what's empty (tone counts as empty while it's still the default); never overwrite your own text.
  const patch: Record<string, string> = {}; // (this file has its own "Partial" type)
  const filled: string[] = [], suggested: string[] = [];
  for (const k of ['name', 'niche', 'audience', 'goals', 'tone', 'linkedinUrl', 'xHandle'] as const) {
    const v = suggestion[k];
    if (!v) continue;
    const cur = String(s[k] ?? '').trim();
    if (!cur || (k === "tone" && cur === DEFAULT_SETTINGS.tone)) { patch[k] = v; filled.push(k); }
    else if (cur.toLowerCase() !== v.toLowerCase()) suggested.push(k);
  }
  if (Object.keys(patch).length) await saveSettings(patch as Record<string, string> as any);
  await kvSet('profileSuggestion', suggestion);
  if (brandFilled.length) await kvSet('brandDirty', true);
  if (filled.length || brandFilled.length) await rescoreAll();
  return { added, filled: [...filled, ...brandFilled.map((k) => `brand.${k}`)], suggested };
}

// ---------- Learn your brand from your activity ----------

/**
 * What your own writing, the topics and people you engage with, and your draft feedback say about
 * your brand. Saved as "learned" (shown on the Brand page) plus suggestions you can accept; it never
 * overwrites what you wrote.
 */
export async function learnBrand({ background = false } = {}): Promise<BrandLearned> {
  const s = await getSettings();
  const [brand, own, interest, affinity, feedback, mine] = await Promise.all([
    getBrand(), db.voice.orderBy('t').reverse().limit(15).toArray(), kvGet<WeightMap>('interest', {}), kvGet<WeightMap>('affinity', {}),
    kvGet<DraftFeedback>('draftFeedback', EMPTY_FEEDBACK), kvGet<MyComment[]>('myComments', []),
  ]);
  if (own.length < 2 && Object.keys(interest).length < 5) {
    throw new Error('Not enough to learn from yet. Write a few comments or posts, or import your profile, then try again.');
  }
  const names = Object.entries(affinity).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([n]) => n);
  const seen = names.length ? await db.posts.where('author').anyOf(names).toArray() : [];
  const headline = new Map(seen.map((p) => [p.author, p.authorHeadline || '']));
  const { data } = await completeJSON(s, {
    ...brandLearnPrompt({
      stated: brandBlock(brand, { audience: s.audience, goals: s.goals }).replace(/^THEIR BRAND[^\n]*\n/, ''),
      ownWriting: own.map((v) => v.text),
      topics: Object.entries(interest).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([t]) => t),
      people: names.map((name) => ({ name, headline: headline.get(name) || '' })),
      liked: feedback.liked.slice(-4).map((x) => x.text),
      disliked: feedback.disliked.slice(-4).map((x) => x.text),
      whatWorks: whatWorksLine(mine),
    }),
    purpose: 'quality', priority: background ? 'background' : 'user', maxTokens: 900, temperature: 0.3,
  });
  const { learned, proposals } = parseBrandLearn(data);
  if (!learned.summary && !learned.themes.length) throw new Error('The model did not return a brand read. Try again.');
  await kvSet('brandLearned', learned);
  await addBrandSuggestions(proposals, 'activity');
  await kvSet('brandDirty', false);
  return learned;
}

/** Your brand changed: re-score the feed and drop replies written for the old brand. */
export async function brandChanged() {
  await rescoreAll();
  await db.suggestions.filter((r) => r.key.startsWith('comment:')).delete();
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
