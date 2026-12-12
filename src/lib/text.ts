// Lightweight text utilities: topic extraction and similarity without any model.

const STOP = new Set(`a about above after again against all also am an and any are aren't as at be because been before being
below between both but by can can't cannot could couldn't did didn't do does doesn't doing don't down during each few for from
further had hadn't has hasn't have haven't having he he'd he'll he's her here here's hers herself him himself his how how's i i'd
i'll i'm i've if in into is isn't it it's its itself let's me more most mustn't my myself no nor not of off on once only or other
ought our ours ourselves out over own same shan't she she'd she'll she's should shouldn't so some such than that that's the their
theirs them themselves then there there's these they they'd they'll they're they've this those through to too under until up very
was wasn't we we'd we'll we're we've were weren't what what's when when's where where's which while who who's whom why why's with
won't would wouldn't you you'd you'll you're you've your yours yourself yourselves just like get got really will one two new also
now even much many make made way well still back time year years day days today thing things lot going go know think see want
need people work use using used every via amp rt yes yeah lol ok okay thanks thank post posts share sharing comment comments
following follow repost reposted more show less translation translate`.split(/\s+/));

export function normalize(text = ''): string {
  return text
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/@[\w_]+/g, ' ')
    .replace(/[^\p{L}\p{N}#+\s'-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenize(text = ''): string[] {
  return normalize(text)
    .split(' ')
    .map((w) => w.replace(/^['#-]+|['-]+$/g, ''))
    .filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w));
}

/**
 * Up to `max` topic keywords: hashtags first, then frequent words and bigrams.
 * Good enough to build an interest profile with no model installed.
 */
export function extractTopics(text = '', max = 8): string[] {
  const tags = [...text.matchAll(/#([\p{L}\p{N}_]{2,40})/gu)].map((m) => m[1].toLowerCase());
  const words = tokenize(text);
  const freq = new Map<string, number>();
  for (const w of words) freq.set(w, (freq.get(w) || 0) + 1);
  for (let i = 0; i < words.length - 1; i++) {
    const bg = `${words[i]} ${words[i + 1]}`;
    freq.set(bg, (freq.get(bg) || 0) + 1.5);
  }
  for (const t of tags) freq.set(t, (freq.get(t) || 0) + 3);
  const ranked = [...freq.entries()]
    .filter(([w, n]) => n >= 2 || tags.includes(w) || (!w.includes(' ') && w.length > 6))
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .map(([w]) => w);
  const out: string[] = [];
  for (const w of ranked) {
    if (out.some((o) => o.split(' ').includes(w) || w.split(' ').includes(o))) continue;
    out.push(w);
    if (out.length >= max) break;
  }
  return out;
}

export function jaccard(a: string[], b: string[]): number {
  const A = new Set(a), B = new Set(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

export function cosine(a?: number[], b?: number[]): number {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export function textSimilarity(a = '', b = ''): number {
  return jaccard(tokenize(a), tokenize(b));
}

export function truncate(s = '', n = 200): string {
  return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
}

export function countEmoji(s = ''): number {
  return (s.match(/\p{Extended_Pictographic}/gu) || []).length;
}

export function hashText(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

const CLICHES = /\b(game[- ]?changer|let me tell you|stay tuned|great post|thanks for sharing|so insightful|couldn'?t agree more|in today'?s fast[- ]paced world|delve|a revelation|let that sink in|read that again|food for thought|this really resonates|this resonates|a testament to|in the ever[- ]evolving|navigat(e|ing) the (complex|ever)|the (ever[- ]changing|evolving) landscape|key takeaway|truly inspiring|so inspiring|kudos to you)\b/i;

/** Drop whole sentences that lean on a cliché; small models use them even when told not to. */
export function scrubCliches(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      const parts = line.split(/(?<=[.!?])\s+/);
      const kept = parts.filter((p) => !CLICHES.test(p));
      return kept.length || !line.trim() ? kept.join(' ') : line; // never blank a line made only of a cliché hook
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Comments: remove the punctuation habits that make text read as machine-written. */
export function humanizeComment(text: string): string {
  const out = dropInventions(scrubCliches(text.trim().replace(/^["“](.*)["”]$/s, '$1')))
    .replace(/\s*—\s*/g, ', ')
    .replace(/\s+–\s+/g, ', ')
    .replace(/;\s+/g, '. ')
    .replace(/(\s#\w+)+\s*$/g, '')
    .replace(/,\s*,/g, ',');
  return plainWords(dropEngagementBait(dropOpeners(oneExclamation(out)))).trim();
}

/** "Great point! ..." / "Absolutely! ..." / "Love this! ...": the opener gives a bot away. Keeps the rest. */
const OPENER = /^(great (point|take|insight|share|question)|love (this|that)|so true|this(?: is (?:so )?(?:true|spot on|gold|great))?|absolutely|totally agree|100%|well put|well said|spot on|such a (great|good) (point|reminder)|what a (great|powerful) (post|reminder|story))\s*[!.,:]+\s+/i;
function dropOpeners(t: string): string {
  const m = t.match(OPENER);
  if (!m) return t;
  const rest = t.slice(m[0].length).trim();
  return rest.length > 12 ? rest.charAt(0).toUpperCase() + rest.slice(1) : t;
}

/** A closing "Thoughts?" / "What do you think?" tacked on to farm replies. Dropped when there is more to the reply. */
const BAIT = /^(thoughts\?|agree\?|what do you think\??|what are your thoughts\??|what's your take\??|curious (to hear|what) (your|others'?|you all|everyone)[^.?!]*[.?!]?|would love to hear (your|others'?)[^.?!]*[.?!]?|anyone else\??)$/i;
function dropEngagementBait(t: string): string {
  const parts = t.split(/(?<=[.!?])\s+/);
  if (parts.length > 1 && BAIT.test(parts[parts.length - 1].trim())) parts.pop();
  return parts.join(' ');
}

/** People rarely type more than one "!" in a short reply. Keep the first, turn the rest into full stops. */
function oneExclamation(t: string): string {
  let seen = false;
  return t.replace(/!+/g, () => (seen ? '.' : ((seen = true), '!')));
}

/** Corporate words nobody says out loud, swapped for the plain one. */
const PLAIN: [RegExp, string][] = [
  [/\butili[sz](e|es|ed|ing)\b/gi, 'us$1'],
  [/\bleverag(e|es|ed|ing)\b/gi, 'us$1'],
  [/\bpivotal\b/gi, 'key'],
  [/\binvaluable\b/gi, 'really useful'],
  [/\bseamless(ly)?\b/gi, 'smooth$1'],
];
function plainWords(t: string): string {
  let out = t;
  for (const [re, to] of PLAIN) {
    out = out.replace(re, (m, ...g) => {
      const w = to.replace(/\$1/g, typeof g[0] === 'string' ? g[0] : '');
      return /^[A-Z]/.test(m) ? w.charAt(0).toUpperCase() + w.slice(1) : w;
    });
  }
  return out;
}

/** First-person claims a small model tends to make up: money, tokens, holdings, investments. */
const MADE_UP = new RegExp([
  // "I have / I've got / I own ..." only when it's about money or holdings
  String.raw`\b(I'?ve got|I have|I own|I hold|I bought|I invested|I'?m (invested|holding|all in))\b[^.!?]{0,30}(\$|\d|\btokens?\b|\bcoins?\b|\bbags?\b|\bwallet\b|\bportfolio\b|\bshares\b|\bstake\b|\bposition\b)`,
  String.raw`\bmy (?:[\w$-]+\s+){0,2}(wallet|portfolio|bags?|holdings|tokens|coins|investments?|position)\b`,
  // "we're building X", "our startup": small models slip into the post author's shoes
  String.raw`\b(we'?re|we are|I'?m|I am) (building|launching|shipping|developing|working on)\b|\bwe (built|launched|shipped|raised)\b|\bwe'?ve (been working|been building|had|built|added|launched|shipped)\b|\bour (startup|company|product|platform|app|team|customers|users)\b`,
  String.raw`\b(I|my)\b[^.!?]{0,40}(\$\s?\d[\d,.]*\s?[kKmM]?|\d[\d,.]*\s?(tokens|coins|ALGO|BTC|ETH|SOL)\b)`,
].join('|'), 'i');

/** Drop sentences that make claims about the person that came from nowhere. Keeps the rest. */
export function dropInventions(text: string): string {
  const parts = text.split(/(?<=[.!?])\s+/);
  const kept = parts.filter((p) => !MADE_UP.test(p));
  return kept.join(' ').trim();
}

/**
 * Drop sentences with code-like names (letters + digits, e.g. "K5112", "GPT-7") that appear nowhere in
 * the sources (post, profile, original text). Small models garble or invent these.
 */
export function dropUnknownCodes(text: string, sources: string): string {
  const known = sources.toLowerCase();
  const parts = text.split(/(?<=[.!?])\s+/);
  const kept = parts.filter((p) => {
    const codes = p.match(/\b[a-z]+[-]?\d+[a-z0-9]*\b|\b\d+[a-z]+[a-z0-9]*\b/gi) || [];
    return codes.every((c) => /^\d+(k|m|s|x|h|d|th|st|nd|rd|am|pm)$/i.test(c) || known.includes(c.toLowerCase()));
  });
  return kept.length ? kept.join(' ').trim() : '';
}

const CONTRACTIONS: Record<string, string> = {
  dont: "don't", cant: "can't", wont: "won't", isnt: "isn't", doesnt: "doesn't", didnt: "didn't", arent: "aren't",
  wasnt: "wasn't", couldnt: "couldn't", shouldnt: "shouldn't", wouldnt: "wouldn't", im: "I'm", ive: "I've", ill: "I'll", id: "I'd",
  thats: "that's", whats: "what's", theyre: "they're", youre: "you're", u: 'you', ur: 'your', pls: 'please', thx: 'thanks',
};

/** Minimal clean-up of someone's own words: capitals, apostrophes, "u", end punctuation. Nothing else. */
export function lightFix(text: string): string {
  let t = text.trim().replace(/\s+/g, ' ');
  // Caps Lock slips: "WAs" -> "was", and a shouted first word before one ("IT WAs" -> "it was").
  if (/\b[A-Z]{2,}[a-z]+\b/.test(t)) {
    t = t.replace(/\b[A-Z]{2,}[a-z]+\b/g, (w) => w.toLowerCase()).replace(/^[A-Z]{2,}\b/, (w) => w.toLowerCase());
  }
  if (t === t.toUpperCase() && /[A-Z]{3,}/.test(t)) t = t.toLowerCase(); // whole reply in caps
  t = t.replace(/\b([A-Za-z]+)\b/g, (w) => {
    const rep = CONTRACTIONS[w.toLowerCase()];
    if (!rep || (w.toLowerCase() === 'ill' || w.toLowerCase() === 'id')) return w === 'i' ? 'I' : w; // "ill"/"id" are real words
    return rep;
  });
  t = t.replace(/\bi\b/g, 'I');
  t = t.charAt(0).toUpperCase() + t.slice(1);
  if (!/[.!?)]$/.test(t)) t += /^(who|what|when|where|why|how|will|would|can|could|is|are|do|does|did|should|any)\b/i.test(t) ? '?' : '.';
  return t;
}

/** Drop sentences that mostly repeat the post (small models parrot the author's own lines back). */
export function dropEchoes(text: string, post: string): string {
  if (!post) return text;
  const postSentences = post.split(/(?<=[.!?\n])\s+/).map((x) => tokenize(x)).filter((x) => x.length >= 3);
  const parts = text.split(/(?<=[.!?])\s+/);
  const kept = parts.filter((p) => {
    const w = tokenize(p);
    if (w.length < 3) return true;
    return !postSentences.some((ps) => jaccard(w, ps) >= 0.6);
  });
  return kept.join(' ').trim();
}

/** Rough word stem: "flexing"/"flexed"/"flex's" -> "flex". Good enough to compare meaning. */
const stem = (w: string) => w.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/(ing|ed|es|s)$/, '').slice(0, 6);
// Filler that carries tone, not meaning: a rewrite doesn't need to keep these.
const FILLER = new Set(['lol', 'lmao', 'haha', 'hahaha', 'yeah', 'yes', 'yep', 'nope', 'okay', 'pls', 'please', 'tbh', 'imo', 'btw', 'really', 'just', 'actually', 'literally', 'omg', 'wow', 'nice', 'hey']);

/** How much of the original's meaning-carrying words a rewrite kept (0..1). */
export function meaningKept(original: string, rewrite: string): number {
  const o = [...new Set(tokenize(original).filter((w) => !FILLER.has(w.toLowerCase())).map(stem).filter((w) => w.length >= 3))];
  if (!o.length) return 1;
  const r = new Set(tokenize(rewrite).map(stem));
  return o.filter((w) => r.has(w)).length / o.length;
}

const FIRST_PERSON = /\b(i|i'm|im|i've|ive|i'll|i'd|me|my|mine|we|we're|our)\b/i;
const HARMLESS_I = /\bI (think|agree|love|like|wonder|guess|bet)\b|\bI'm (curious|wondering)\b|\bI'd love to\b/i;

/** If your reply says nothing about yourself, drop rewrite sentences that invent things about you. */
export function dropNewClaims(rewrite: string, original: string): string {
  // "nice meeting you", "saw you there" also speak about yourself, just without "I".
  if (FIRST_PERSON.test(original) || /\b(meet|met|meeting|see|saw|seeing|talk(ed|ing)? (to|with))\s+you\b/i.test(original)) return rewrite;
  const parts = rewrite.split(/(?<=[.!?])\s+/);
  const kept = parts.filter((p) => !FIRST_PERSON.test(p) || HARMLESS_I.test(p));
  return kept.join(' ').trim();
}

// ---------- Background leaks ----------
// The person's niche, samples and voice profile are in every prompt so drafts sound like them. Small
// models then drop those topics ("x402", "agentic commerce") into posts about something else.
// These helpers find background terms the current context never mentions, so we can ban and strip them.

const GENERIC_CODE = /^\d+(k|m|s|x|h|d|th|st|nd|rd|am|pm|px|gb|mb)$/i;

/** Distinctive terms in background text: code-like names (x402, k512), $tickers, and niche phrases. */
export function distinctTerms(background: string, niche = ''): string[] {
  const codes = (background.match(/\$[a-z][a-z0-9]{1,9}\b|\b[a-z]+-?\d+[a-z0-9]*\b|\b\d+[a-z]+[a-z0-9]*\b/gi) || [])
    .filter((c) => !GENERIC_CODE.test(c));
  // Each niche item ("agentic commerce", "Algorand") is a topic of theirs; skip tiny or generic ones.
  const phrases = niche.split(/[,\n;/|]/).map((x) => x.trim()).filter((x) => x.length >= 4 && !/^(ai|tech|startups?|business|marketing|technology|growth|leadership|career|life)$/i.test(x));
  return [...new Set([...codes, ...phrases].map((t) => t.toLowerCase()))];
}

const termRe = (t: string) => new RegExp(`(^|[^a-z0-9$])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[\\s-]+')}(?![a-z0-9])`, 'i');

/** Mentioned in the text? Word-boundary, case-insensitive; "x402" also matches "X402" and "x-402"-free text only. */
export function mentions(text: string, term: string): boolean {
  return termRe(term).test(text);
}

/** Background terms the context does not mention: these must not appear in the output. */
export function leakedTerms(background: string, context: string, niche = ''): string[] {
  // A niche phrase counts as in context if its main word is there ("AI agents" vs "agents").
  return distinctTerms(background, niche).filter((t) => !mentions(context, t) && !t.split(/\s+/).some((w) => w.length >= 5 && mentions(context, w)));
}

/** Remove sentences that mention any banned term. Keeps line breaks (paragraphs) intact. */
export function stripTerms(text: string, terms: string[]): string {
  if (!terms.length) return text;
  const res = terms.map(termRe);
  return text
    .split('\n')
    .map((line) => {
      let dropped = false;
      return line.split(/(?<=[.!?])\s+/).filter((s) => {
        // A sentence that leans on a removed one ("It makes...") goes with it.
        const drop = res.some((r) => r.test(s)) || (dropped && /^(it|this|that|they|these|those|its)\b/i.test(s));
        dropped = drop;
        return !drop;
      }).join(' ');
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Posts: the LinkedIn-bro tics that make a post read as AI ("Let that sink in.", a closing "Agree?"). */
export function humanizePost(text: string): string {
  const lines = scrubCliches(text).replace(/\s*—\s*/g, ', ').split('\n');
  // A last line that only farms comments ("Agree?", "Thoughts? 👇") goes.
  const blankTail = () => { while (lines.length > 1 && !lines[lines.length - 1].trim()) lines.pop(); };
  blankTail();
  while (lines.length > 1 && /^\s*(agree\??|thoughts\??|what do you think\??|what are your thoughts\??|👇+|drop (a|your) [^.?!]{1,30} (below|in the comments)[.!]?)\s*👇?\s*$/iu.test(lines[lines.length - 1])) { lines.pop(); blankTail(); }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
