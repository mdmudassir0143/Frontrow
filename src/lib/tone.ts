// Is a post a joke, sarcastic, or serious? Small models take jokes literally unless told, so we decide
// first: clear signals in code; for short posts without them, one tiny model question.

export type Tone = 'joke' | 'sarcasm' | 'serious';
export interface ToneRead { tone: Tone; /** What the joke/sarcasm is about, if known. */ target?: string; sure: boolean }

const JOKE = [
  /^(me|you|interviewer|recruiter|hr|boss|manager|client|customer|pm|ceo|investor|vc|teacher|mom|dad|my (mom|dad|manager|boss|wife|husband|friend)|nobody|everyone|also me|literally everyone)\s*:/im, // dialogue format
  /[\u{1F602}\u{1F923}\u{1F480}\u{1F62D}\u{1F921}]/u, // laughing, skull, sobbing, clown emoji
  /\b(lol|lmao|lmfao|rofl|haha+|hehe|jk)\b/i,
  /\b(pov|nobody|me irl)\s*:/i,
  /\btell me you\b.+\bwithout telling me\b/i,
  /\bbe like\b/i,
];
const SARCASM = [
  /\bjust (put|add|slap|stick|throw|call it)\b.{0,60}\b(and|then)\b.{0,30}\bwatch\b/i, // "just put X in the name and watch..."
  /\bwatch (your|the|my|their|it)\b.{0,25}\b(pump|moon|skyrocket|10x|100x|explode)\b/i,
  /(^|\s)\/s\b/,
  /\bsaid no one ever\b/i,
  /\bnothing says\b.{0,40}\blike\b/i,
  /\b(groundbreaking|revolutionary|genius)\b.{0,30}[\u{1F644}\u{1F9D0}]/u, // eye-roll / monocle
  /\bwhat could (possibly )?go wrong\b/i,
];

const NEWS_LABEL = /^\s*(the \w+|why( it)? matters?|why|what|how|who|when|context|background|update|note|tl;?dr|bottom line|takeaway|key \w+|result|source|link|role|location|date|deadline|apply|details?|summary|step \d+|day \d+|q|a|pros?|cons?|ps|p\.s\.|edit)\s*:/i;

/** Signals in the text itself. `sure` = no need to ask the model. */
export function toneFromText(text: string): ToneRead {
  const t = text.trim();
  // Chat-style lines ("Me: ...", "Boss: ...") are a joke format; news-style labels ("The move: ...",
  // "Why it matters: ...") are not. A dialogue line has a 1-2 word speaker and a short line.
  const dialogueLines = (t.match(/^\s*[A-Za-z]+(?: [A-Za-z]+)?:[ \t]+[^\n]{1,90}$/gm) || [])
    .filter((l) => !NEWS_LABEL.test(l)).length;
  if (SARCASM.some((r) => r.test(t))) return { tone: 'sarcasm', sure: true };
  if (dialogueLines >= 2 || JOKE.some((r) => r.test(t))) return { tone: 'joke', sure: true };
  const words = t.split(/\s+/).length;
  // Long, structured posts are almost always serious; short ones are where jokes hide.
  return { tone: 'serious', sure: words > 60 };
}

/** The tiny model question for short posts without clear signals. */
export function tonePrompt(text: string) {
  return {
    system: 'You classify the tone of a social media post. Reply with JSON only.',
    prompt: `Post:
"""
${text.slice(0, 600)}
"""
Is this post a joke/meme, sarcastic (saying the opposite of what it means, mocking something), or serious?
Return JSON: {"tone":"joke|sarcasm|serious","target":"in 3-8 words, what it is joking about or mocking (empty if serious)"}`,
  };
}

export function parseTone(data: any): ToneRead {
  const tone = String(data?.tone || '').toLowerCase();
  return {
    tone: tone.startsWith('sarc') ? 'sarcasm' : tone.startsWith('joke') || tone.includes('meme') ? 'joke' : 'serious',
    target: String(data?.target || '').trim().slice(0, 80) || undefined,
    sure: true,
  };
}
