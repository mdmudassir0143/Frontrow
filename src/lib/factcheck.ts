// Fact-check a claim in your own reply against free public sources (Wikipedia, Hacker News).
// Only search keywords taken from your reply are sent; nothing about you or your account.
import { jaccard, tokenize } from './text';

export interface Source { title: string; url: string; snippet: string }
export interface FactCheck {
  verdict: 'supported' | 'partly' | 'unsupported' | 'unknown';
  /** One sentence: what is actually true, per the sources. */
  note: string;
  sources: Source[];
}

/**
 * Is this a public, checkable claim about the world, e.g. "zephyr is working on pq since 2022"?
 * Not personal remarks ("it was nice meeting you there"), feelings, opinions or questions.
 * Needs a checkable detail (a year, a number, or a concrete event like launched/founded/raised).
 */
export function looksFactual(text: string): boolean {
  const t = text.trim();
  if (t.split(/\s+/).length < 4 || /\?\s*$/.test(t)) return false;
  // About you or the person you're talking to: nothing a public source could confirm.
  if (/\b(i|i'm|im|i've|me|my|we|we're|our|us|you|your|you're)\b/i.test(t)) return false;
  // Opinions and feelings.
  if (/\b(nice|great|love|best|worst|amazing|awesome|cool|think|feel|hope|wish|agree|congrats)\b/i.test(t)) return false;
  const year = /\b(19|20)\d{2}\b/.test(t);
  const number = /\b\d[\d,.]*\s?(%|k|m|bn|million|billion|users|tps|x)\b/i.test(t);
  const event = /\b(since|launched|founded|released|raised|acquired|built on|working on|introduced|announced|invented|created|partnered|listed|hacked|shut down)\b/i.test(t);
  return year || number || event;
}

const ABBR: Record<string, string> = {
  pq: 'post-quantum', qc: 'quantum computing', zk: 'zero-knowledge', zkp: 'zero-knowledge proof', l1: 'layer 1', l2: 'layer 2',
  mainnet: 'main network', testnet: 'test network', defi: 'decentralized finance', nft: 'non-fungible token', ai: 'artificial intelligence', llm: 'large language model', tps: 'transactions per second',
};
const FILLER = new Set(['working', 'since', 'think', 'really', 'actually', 'pretty', 'already', 'just', 'lot', 'lots', 'stuff', 'thing', 'things', 'guys', 'yeah', 'yes', 'no', 'not']);

/** Search keywords from the claim: abbreviations expanded, filler dropped, years kept. */
export function claimQuery(text: string): string {
  const words = text.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(Boolean);
  const kept: string[] = [];
  for (const w of words) {
    if (ABBR[w]) kept.push(ABBR[w]);
    else if (/^(19|20)\d{2}$/.test(w)) continue; // years help ranking, not search
    else if (w.length > 2 && !FILLER.has(w) && tokenize(w).length) kept.push(w);
  }
  return [...new Set(kept)].slice(0, 6).join(' ');
}

async function getJSON(url: string, ms = 7000): Promise<any> {
  for (let attempt = 0; attempt < 2; attempt++) { // one retry: Wikipedia sometimes answers slowly
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try {
      const r = await fetch(url, { signal: ctrl.signal });
      if (r.ok) return await r.json();
      if (r.status < 500 && r.status !== 429) return null;
    } catch { /* timeout or offline: retry once */ } finally { clearTimeout(t); }
    await new Promise((res) => setTimeout(res, 600));
  }
  return null;
}

/** Sentences from a text that best match the claim (shared words, matching years). */
export function bestSentences(text: string, claim: string, n = 4): string[] {
  const q = tokenize(`${claim} ${claimQuery(claim)}`);
  const years = claim.match(/\b(19|20)\d{2}\b/g) || [];
  return text
    .replace(/\n=+[^=]+=+\n/g, '\n')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 40 && s.length < 400)
    .map((s) => ({ s, score: jaccard(q, tokenize(s)) * 10 + q.filter((w) => s.toLowerCase().includes(w)).length + (years.some((y) => s.includes(y)) ? 2 : 0) }))
    .filter((x) => x.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, n)
    .map((x) => x.s);
}

const W = 'https://en.wikipedia.org/w/api.php?format=json&origin=*';

async function wikipedia(claim: string): Promise<Source[]> {
  const q = claimQuery(claim);
  if (!q) return [];
  const search = await getJSON(`${W}&action=query&list=search&srlimit=2&srsearch=${encodeURIComponent(q)}`);
  const titles: string[] = (search?.query?.search || []).map((x: any) => x.title);
  const out: Source[] = [];
  for (const title of titles) {
    const page = await getJSON(`${W}&action=query&prop=extracts&explaintext=1&redirects=1&titles=${encodeURIComponent(title)}`);
    const extract: string = (Object.values(page?.query?.pages || {})[0] as any)?.extract || '';
    for (const snippet of bestSentences(extract, claim, 3)) {
      out.push({ title: `Wikipedia: ${title}`, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`, snippet });
    }
  }
  return out;
}

async function hackerNews(claim: string): Promise<Source[]> {
  const q = claimQuery(claim);
  if (!q) return [];
  const r = await getJSON(`https://hn.algolia.com/api/v1/search?tags=story&hitsPerPage=3&query=${encodeURIComponent(q)}`);
  return (r?.hits || [])
    .filter((h: any) => h.title)
    .map((h: any) => ({ title: 'Hacker News', url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`, snippet: `${h.title} (${String(h.created_at || '').slice(0, 10)})` }));
}

const cache = new Map<string, { t: number; sources: Source[] }>();

/** Gather evidence for a claim. Empty when nothing relevant was found or offline. Cached for an hour. */
export async function findSources(claim: string): Promise<Source[]> {
  const key = claimQuery(claim) + '|' + (claim.match(/\b(?:19|20)\d{2}\b/g) || []).join(',');
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < 3_600_000) return hit.sources;
  const [w, h] = await Promise.all([wikipedia(claim).catch(() => []), hackerNews(claim).catch(() => [])]);
  const sources = [...w.slice(0, 5), ...h.slice(0, 2)];
  if (w.length) cache.set(key, { t: Date.now(), sources }); // don't cache a failed Wikipedia lookup
  return sources;
}

const years = (s: string): string[] => s.match(/\b(?:19|20)\d{2}\b/g) ?? [];

/** "It has ..." → "Zephyr has ..." using the source's page title. */
function withSubject(sentence: string, title: string): string {
  const subject = title.replace(/^Wikipedia:\s*/, '').replace(/\s*\(.*\)$/, '');
  return sentence.replace(/^It(s)?\b/, (_, s) => (s ? `${subject}'s` : subject)).replace(/^Since (\d{4}), it\b/, `Since $1, ${subject}`);
}

/**
 * Decide in code (not by the model) whether the sources back the claim:
 * the best sentence must contain the claim's key terms (page title counts for the subject);
 * if the claim has a year, it must match, otherwise the sources disagree.
 */
export function judgeClaim(claim: string, sources: Source[]): { verdict: FactCheck['verdict']; note: string; best?: Source } {
  const terms = [...new Set(tokenize(claimQuery(claim)))];
  const claimYears = years(claim);
  if (!terms.length || !sources.length) return { verdict: 'unknown', note: 'No public source found for this claim. Double-check it before posting.' };
  let best: { src: Source; cover: number; yearOk: boolean; yearClash: boolean } | null = null;
  for (const src of sources) {
    const hay = `${src.title} ${src.snippet}`.toLowerCase();
    const cover = terms.filter((t) => hay.includes(t)).length / terms.length;
    const ys = years(src.snippet);
    const yearOk = !claimYears.length || claimYears.every((y) => ys.includes(y));
    const yearClash = claimYears.length > 0 && ys.length > 0 && !yearOk;
    const rank = cover + (yearOk && claimYears.length ? 0.5 : 0) - (src.title === 'Hacker News' ? 0.1 : 0);
    const bestRank = best ? best.cover + (best.yearOk && claimYears.length ? 0.5 : 0) - (best.src.title === 'Hacker News' ? 0.1 : 0) : -1;
    if (rank > bestRank) best = { src, cover, yearOk, yearClash };
  }
  if (!best || best.cover < 0.66) return { verdict: 'unknown', note: 'The sources found don’t clearly cover this. Double-check it before posting.' };
  const note = withSubject(best.src.snippet, best.src.title);
  if (best.yearOk) return { verdict: 'supported', note, best: best.src };
  if (best.yearClash) return { verdict: 'unsupported', note, best: best.src };
  return { verdict: 'partly', note, best: best.src };
}
