// The brand brain: who you are as a brand, who you want to build relationships with, why you post,
// what you stand for and how you think. You write it; Frontrow also proposes additions from your
// profile and from how you actually behave (what you write, who and what you engage with).
// Every prompt and the post scoring read it, so drafts build *your* persona, not just a good reply.
import { kvGet, kvSet } from './db';
import { tokenize, truncate } from './text';
import type { Platform } from './types';
import { professionLabel } from './professions';

export interface Brand {
  /** A profession category id (see professions.ts), or your own words. */
  profession: string;
  /** One line: what you want people to think of when they see your name. */
  positioning: string;
  /** Your real background, work and proof points. The only facts about you a draft may use. */
  story: string;
  /** Who exactly you want to reach, and what they care about or struggle with. */
  audienceDetail: string;
  /** The people you want relationships with (roles, titles, kinds of people), comma separated. */
  connections: string;
  /** What those relationships are for: clients, peers, collaborators, hiring, investors... */
  connectionIntent: string;
  /** Why you're building a presence, and what success looks like. */
  motivation: string;
  /** 3-5 themes you want to own, one per line. */
  pillars: string;
  /** Opinions you hold and are happy to defend, one per line. */
  beliefs: string;
  /** How you reason and what you add to a conversation. */
  thinking: string;
  /** Personality traits that should come through. */
  personality: string;
  /** Things your brand always does / never does. */
  dos: string;
  donts: string;
  /** How you show up on each network. Empty = Frontrow's default (LinkedIn warm, X funny). */
  linkedinPersona: string;
  xPersona: string;
  updatedAt?: number;
}

export type BrandField = Exclude<keyof Brand, 'updatedAt'>;

export const EMPTY_BRAND: Brand = {
  profession: '', positioning: '', story: '', audienceDetail: '', connections: '', connectionIntent: '', motivation: '',
  pillars: '', beliefs: '', thinking: '', personality: '', dos: '', donts: '', linkedinPersona: '', xPersona: '',
};

export const BRAND_FIELDS = Object.keys(EMPTY_BRAND) as BrandField[];

/** What Frontrow worked out from your activity (rebuilt now and then; never overwrites what you wrote). */
export interface BrandLearned {
  t: number;
  /** How your activity comes across, in 2-3 sentences. */
  summary: string;
  /** Themes you keep coming back to. */
  themes: string[];
  /** Stances you've expressed in your own writing. */
  beliefs: string[];
  /** How you tend to reason, from your writing. */
  thinking: string;
  /** Who you actually engage with. */
  engagingWith: string;
  /** Where what you do doesn't match what you said you want. */
  gaps: string[];
}

/** A proposed value for a brand field, from your profile or your activity. You accept or dismiss it. */
export interface BrandSuggestion { field: BrandField; value: string; from: 'profile' | 'activity'; t: number }

export async function getBrand(): Promise<Brand> {
  return { ...EMPTY_BRAND, ...(await kvGet<Partial<Brand>>('brand', {})) };
}

export async function saveBrand(patch: Partial<Brand>): Promise<Brand> {
  const next = { ...(await getBrand()), ...patch, updatedAt: Date.now() };
  await kvSet('brand', next);
  return next;
}

export const brandIsEmpty = (b: Brand) => BRAND_FIELDS.every((k) => !b[k].trim());

/** Lines or comma-separated items. */
export const listOf = (v: string, sep: RegExp = /\n+/) => v.split(sep).map((x) => x.replace(/^[-•*\d.)\s]+/, '').trim()).filter(Boolean);

/** The people you want to connect with, as match phrases ("founders", "engineering managers"). */
export function connectionTargets(b: Pick<Brand, 'connections'>): string[] {
  return listOf(b.connections, /[,\n;]+/).map((x) => x.toLowerCase()).filter((x) => x.length >= 2).slice(0, 20);
}

const stem = (w: string) => w.replace(/(ies|es|s)$/, '');

/** Is this author one of the people you want a relationship with? Matched on their name and headline. */
export function matchesTarget(who: string, targets: string[]): string | null {
  if (!who.trim() || !targets.length) return null;
  const words = new Set(who.toLowerCase().split(/[^a-z0-9+#]+/).filter(Boolean).map(stem));
  const low = who.toLowerCase();
  for (const t of targets) {
    if (low.includes(t)) return t;
    const tw = t.split(/[^a-z0-9+#]+/).filter((w) => w.length > 1 && !TARGET_FILLER.has(w)).map(stem);
    if (tw.length && tw.every((w) => words.has(w))) return t;
  }
  return null;
}
const TARGET_FILLER = new Set(['and', 'or', 'of', 'in', 'at', 'the', 'a', 'an', 'for', 'who', 'people', 'folks']);

/** 0..1: how strongly a post's author is someone you want to connect with. */
export const connectionScore = (who: string, targets: string[]) => (matchesTarget(who, targets) ? 1 : 0);

/**
 * Which of your pillars or beliefs a post touches, if any. Shared meaningful words between the post
 * and a pillar/belief line; one strong word is enough for a short pillar ("AI agents").
 */
export function brandAngle(b: Pick<Brand, 'pillars' | 'beliefs'>, text: string): string | null {
  const post = new Set(tokenize(text).map(stem));
  let best: { line: string; hits: number; need: number } | null = null;
  for (const line of [...listOf(b.pillars), ...listOf(b.beliefs)]) {
    const words = [...new Set(tokenize(line).map(stem))].filter((w) => w.length >= 3);
    if (!words.length) continue;
    const hits = words.filter((w) => post.has(w)).length;
    const need = words.length <= 2 ? 1 : 2;
    if (hits >= need && (!best || hits / words.length > best.hits / best.need)) best = { line, hits, need };
  }
  return best?.line ?? null;
}

/** On X, replies are funny by default. A persona you wrote that isn't about humour turns that off. */
export function xFunny(b: Pick<Brand, 'xPersona'>): boolean {
  const p = b.xPersona.trim();
  if (!p) return true;
  // "no jokes", "without humour", "not funny" mean the opposite.
  const said = p.replace(/\b(no|not|without|zero|never)\s+(\w+\s+)?(jokes?|humou?r|memes?|funny|sarcasm|banter)\b/gi, '');
  return /\b(funny|humou?r|witty|wit|sarcas\w*|memes?|jokes?|playful|banter|shitpost|roast|ironic)\b/i.test(said);
}

/** The brand as prompt text. Kept short: small local models read every word before writing. */
export function brandBlock(b: Brand, opts: { platform?: Platform; audience?: string; goals?: string } = {}): string {
  const items = (v: string, n: number, max: number) => listOf(v).slice(0, n).map((x) => truncate(x, max));
  const pillars = items(b.pillars, 5, 60);
  const beliefs = items(b.beliefs, 5, 140);
  const persona = opts.platform === 'x' ? b.xPersona : opts.platform === 'linkedin' ? b.linkedinPersona : '';
  const lines = [
    b.profession && `Profession: ${truncate(professionLabel(b.profession), 80)}`,
    b.positioning && `Wants to be known as: ${truncate(b.positioning, 200)}`,
    b.story && `Their real background and proof points (the ONLY facts about them you may use): ${truncate(b.story, 500)}`,
    (b.audienceDetail || opts.audience) && `Audience: ${truncate(b.audienceDetail || opts.audience || '', 240)}`,
    b.connections && `People they want relationships with: ${truncate(b.connections, 200)}${b.connectionIntent ? ` (for: ${truncate(b.connectionIntent, 120)})` : ''}`,
    (b.motivation || opts.goals) && `Why they post: ${truncate(b.motivation || opts.goals || '', 240)}`,
    pillars.length && `Content pillars: ${pillars.join('; ')}`,
    beliefs.length && `What they believe:\n${beliefs.map((x) => `  - ${x}`).join('\n')}`,
    b.thinking && `How they think: ${truncate(b.thinking, 240)}`,
    b.personality && `Personality: ${truncate(b.personality, 160)}`,
    b.dos && `Their brand always: ${truncate(b.dos, 200)}`,
    b.donts && `Their brand never: ${truncate(b.donts, 200)}`,
    persona && `How they show up on ${opts.platform === 'x' ? 'X' : 'LinkedIn'} (this wins over any default vibe): ${truncate(persona, 200)}`,
  ].filter(Boolean) as string[];
  return lines.length ? `THEIR BRAND (every draft should build this persona)\n${lines.join('\n')}` : '';
}

/** All brand text, for the guards that decide which names and codes a draft may use. */
export const brandText = (b: Brand) => BRAND_FIELDS.map((k) => b[k]).filter(Boolean).join('\n');

// ---------- Learning the brand from your profile and activity ----------

export interface BrandEvidence {
  stated: string;
  ownWriting: string[];
  topics: string[];
  people: { name: string; headline: string }[];
  liked: string[];
  disliked: string[];
  whatWorks: string;
}

export function brandLearnPrompt(e: BrandEvidence) {
  return {
    system: 'You are a personal-brand strategist. You study ONE person\'s real activity on LinkedIn and X and describe the brand it builds. Only use the evidence given: never invent jobs, companies, numbers or achievements. Reply with JSON only.',
    prompt: `WHAT THEY SAID ABOUT THEIR BRAND
${e.stated || '(nothing yet)'}

THEIR OWN POSTS AND COMMENTS (newest first)
${e.ownWriting.length ? e.ownWriting.map((t, i) => `[${i + 1}] ${truncate(t, 320)}`).join('\n') : '(none yet)'}

TOPICS THEY ENGAGE WITH MOST
${e.topics.join(', ') || '(not enough data)'}

PEOPLE THEY ENGAGE WITH MOST
${e.people.length ? e.people.map((p) => `- ${p.name}${p.headline ? `: ${truncate(p.headline, 90)}` : ''}`).join('\n') : '(not enough data)'}
${e.liked.length ? `\nDRAFTS THEY LIKED\n${e.liked.map((t) => `- ${truncate(t, 140)}`).join('\n')}\n` : ''}${e.disliked.length ? `\nDRAFTS THEY REJECTED\n${e.disliked.map((t) => `- ${truncate(t, 140)}`).join('\n')}\n` : ''}${e.whatWorks ? `\nWHAT HAS WORKED\n${e.whatWorks}\n` : ''}
Describe the brand their activity builds, and propose additions to their brand where the evidence is clear.
- summary: 2-3 sentences, how they come across, written to them ("You come across as...")
- themes: 3-5 themes they keep coming back to, 2-5 words each
- beliefs: up to 4 opinions they've actually expressed, one sentence each, in first person
- thinking: one sentence on how they reason (e.g. "starts from a concrete example, then generalises")
- engagingWith: one sentence on who they engage with most
- gaps: up to 3 short, specific mismatches between what they said they want and what they do (empty if none)
- positioning: one line they could be known for, based on the evidence
- pillars: 3-5 content pillars, one per line
- connections: kinds of people they seem to want to build relationships with, comma separated
Return JSON: {"summary":"...","themes":["..."],"beliefs":["..."],"thinking":"...","engagingWith":"...","gaps":["..."],"positioning":"...","pillars":"...","connections":"..."}`,
  };
}

const str = (v: unknown, max: number) => String(v ?? '').replace(/[ \t]+/g, ' ').trim().slice(0, max);
const arr = (v: unknown, n: number, max: number) =>
  (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/\n+/) : []).map((x) => str(x, max)).filter((x) => x.length > 2).slice(0, n);

/** Turn the model's answer into what's learned + suggestions for empty or different fields. */
export function parseBrandLearn(data: any, now = Date.now()): { learned: BrandLearned; proposals: Partial<Record<BrandField, string>> } {
  const learned: BrandLearned = {
    t: now,
    summary: str(data?.summary, 500),
    themes: arr(data?.themes, 5, 60),
    beliefs: arr(data?.beliefs, 4, 200),
    thinking: str(data?.thinking, 240),
    engagingWith: str(data?.engagingWith, 240),
    gaps: arr(data?.gaps, 3, 200),
  };
  const pillars = arr(data?.pillars, 5, 60).join('\n');
  const proposals: Partial<Record<BrandField, string>> = {
    positioning: str(data?.positioning, 200) || undefined,
    pillars: pillars || undefined,
    connections: str(data?.connections, 200) || undefined,
    beliefs: learned.beliefs.join('\n') || undefined,
    thinking: learned.thinking || undefined,
  };
  for (const k of Object.keys(proposals) as BrandField[]) if (!proposals[k]) delete proposals[k];
  return { learned, proposals };
}

/** Keep proposals that add something: a field you left empty, or a value that differs from yours. */
export async function addBrandSuggestions(proposals: Partial<Record<BrandField, string>>, from: BrandSuggestion['from']) {
  const brand = await getBrand();
  const dismissed = new Set(await kvGet<string[]>('brandDismissed', []));
  const cur = await kvGet<BrandSuggestion[]>('brandSuggestions', []);
  const byField = new Map(cur.map((x) => [x.field, x]));
  for (const [field, value] of Object.entries(proposals) as [BrandField, string][]) {
    const v = value?.trim();
    if (!v || dismissed.has(`${field}:${v.toLowerCase()}`)) continue;
    if (brand[field].trim().toLowerCase() === v.toLowerCase()) continue;
    byField.set(field, { field, value: v, from, t: Date.now() });
  }
  await kvSet('brandSuggestions', [...byField.values()]);
}

/** Fill only the empty fields straight away (first-time setup); the rest stay as suggestions. */
export async function fillEmptyBrand(proposals: Partial<Record<BrandField, string>>): Promise<BrandField[]> {
  const brand = await getBrand();
  const patch: Partial<Brand> = {};
  for (const [k, v] of Object.entries(proposals) as [BrandField, string][]) if (v?.trim() && !brand[k].trim()) patch[k] = v.trim();
  if (Object.keys(patch).length) await saveBrand(patch);
  return Object.keys(patch) as BrandField[];
}

export async function dismissBrandSuggestion(s: Pick<BrandSuggestion, 'field' | 'value'>) {
  const d = await kvGet<string[]>('brandDismissed', []);
  await kvSet('brandDismissed', [...new Set([...d, `${s.field}:${s.value.toLowerCase()}`])].slice(-200));
  await kvSet('brandSuggestions', (await kvGet<BrandSuggestion[]>('brandSuggestions', [])).filter((x) => !(x.field === s.field && x.value === s.value)));
}
