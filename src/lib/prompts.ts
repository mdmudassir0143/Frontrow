// Prompt builders. Output is always JSON so the UI can render it.

import { truncate } from './text';
import type { Settings, StoredPost, TrendItem, VoiceSample, EditPair } from './types';

type Voice = { profile?: string; rules?: string[] };
type Example = Pick<VoiceSample, 'kind' | 'platform' | 'text'>;

const BANNED = [
  'Great post', 'Thanks for sharing', 'So insightful', 'Love this', 'This is so true', 'Couldn\'t agree more',
  'Spot on', 'In today\'s fast-paced world', 'game-changer', 'delve', 'Absolutely!', 'Well said',
];

function aboutYou(s: Settings, voice?: Voice) {
  const lines = [
    s.name && `Name: ${s.name}`,
    s.niche && `Niche / topics: ${s.niche}`,
    s.audience && `Audience they want to reach: ${s.audience}`,
    s.goals && `Goals: ${s.goals}`,
    s.tone && `Tone: ${s.tone}`,
    s.languages && `Writes in: ${s.languages}`,
    s.avoid && `Never talk about: ${s.avoid}`,
  ].filter(Boolean) as string[];
  if (voice?.profile) lines.push(`Voice profile (learned from their writing): ${voice.profile}`);
  if (voice?.rules?.length) lines.push(`Style rules learned from how they edit drafts:\n- ${voice.rules.join('\n- ')}`);
  return lines.join('\n');
}

function examplesBlock(examples?: Example[]) {
  if (!examples?.length) return 'No writing samples yet.';
  return examples.map((e, i) => `[${i + 1}] (${e.kind} on ${e.platform}) ${truncate(e.text, 600)}`).join('\n\n');
}

/** What kind of post this is, so replies can match it. Cheap heuristics, no model call. */
export function postKind(text: string): { kind: 'question' | 'casual' | 'announcement' | 'story' | 'opinion' | 'educational'; short: boolean; emoji: boolean } {
  const t = text.trim();
  const words = t.split(/\s+/).length;
  const emoji = /\p{Extended_Pictographic}/u.test(t);
  const short = words < 45;
  const asks = /\?\s*($|\n)|\b(what about you|what about yours|anyone else|thoughts\?|agree\?|who else|how do you|what do you)\b/i.test(t);
  let kind: ReturnType<typeof postKind>['kind'] = 'opinion';
  if (/\b(excited|thrilled|happy|proud) to (announce|share)|\b(we('re| are) hiring|launched|just shipped|now live|joined|new role|promoted)\b/i.test(t)) kind = 'announcement';
  else if (asks && short) kind = 'question';
  else if (short) kind = 'casual';
  else if (/^\s*(\d+[.)]|[-•])\s/m.test(t) || /\b(how to|steps|tips|guide|lessons|framework)\b/i.test(t)) kind = 'educational';
  else if (/\b(I|we) (was|were|had|remember|learned|realised|realized)\b/i.test(t)) kind = 'story';
  else if (asks) kind = 'question';
  return { kind, short, emoji };
}

const KIND_GUIDE: Record<ReturnType<typeof postKind>['kind'], string> = {
  question: 'The post asks the audience something. The best replies simply ANSWER it, warmly and honestly, like a friend would, then add one small detail.',
  casual: 'This is a casual, conversational post. Reply like a real person scrolling: relaxed, friendly, short. Agreeing and adding a tiny observation is perfect. Do not lecture.',
  announcement: 'This is an announcement or milestone. Lead with genuine congratulations or excitement that names the specific thing, then a short supportive note or question.',
  story: 'This is a personal story. React to the specific moment in it, relate briefly, be kind.',
  opinion: 'This is an opinion. Supportive agreement that adds a reason, a gentle nuance, or a curious question all work.',
  educational: 'This is a how-to or lessons post. Say which point landed for you and why, add one practical tip, or ask a follow-up.',
};

export function commentPrompt({ settings, voice, examples, post, humanExamples }: {
  settings: Settings; voice?: Voice; examples?: Example[];
  post: Pick<StoredPost, 'platform' | 'author' | 'authorHeadline' | 'text' | 'comments'>;
  /** Comments by other people that got likes: style reference only. */
  humanExamples?: { text: string; likes: number }[];
}) {
  const k = postKind(post.text);
  const x = post.platform === 'x';
  const limit = k.short
    ? (x ? 'Keep every reply under 140 characters except "Your take" (under 220).' : 'Keep every comment to 1-2 short sentences.')
    : (x ? 'Each reply under 240 characters.' : 'Each comment 1-3 sentences, under 350 characters.');
  const quote = x ? 'Quote post' : 'Repost with your take';
  const system = `You write replies to social media posts for ONE specific person, in their voice. Your replies read like a real human typed them on their phone: warm, natural, specific to the post.
Hard rules:
- Never invent anything about the person: no projects, companies, wallets, holdings, numbers, clients or events they did not mention in their profile or samples.
- Never introduce technical terms, products or tickers that are not in the post or the person's profile.
- Never use: ${BANNED.join(', ')}.
- Talk to the author ("you"), never about them in the third person.
- Hashtags: none.${k.emoji ? '' : ' Emoji: none.'}
Reply with JSON only.`;

  const existing = (post.comments || []).filter((c) => c.text.trim()).slice(0, 6);
  const existingBlock = existing.length
    ? `OTHER PEOPLE'S COMMENTS ON THIS POST (don't repeat them; match their friendliness)
${existing.map((c, i) => `${i + 1}. ${c.author || 'Someone'}${c.likes ? ` (${c.likes} likes)` : ''}: ${truncate(c.text, 240)}`).join('\n')}`
    : '';
  const human = (humanExamples || []).slice(0, 4);
  const humanBlock = human.length
    ? `REAL COMMENTS THAT GOT LIKES (copy the tone and rhythm, never the content)
${human.map((c) => `- ${truncate(c.text, 220)}`).join('\n')}`
    : '';

  const prompt = `ABOUT THE PERSON
${aboutYou(settings, voice)}

THEIR PAST WRITING (match this voice)
${examplesBlock(examples)}

THE POST (${x ? 'X / Twitter' : 'LinkedIn'}) by ${post.author || 'someone'}${post.authorHeadline ? ` — ${post.authorHeadline}` : ''}
"""
${truncate(post.text, 2500)}
"""

WHAT KIND OF POST THIS IS
${KIND_GUIDE[k.kind]}
${existingBlock ? `\n${existingBlock}\n` : ''}${humanBlock ? `\n${humanBlock}\n` : ''}
EXAMPLE OF THE TONE WE WANT (a different post, for style only)
Post: "Shipped our new onboarding today. Took 3 rewrites. What's the hardest thing you've rebuilt?"
Good: "Congrats on shipping it! Third rewrite is usually the one that sticks. For me it was our settings page, rebuilt it twice."
Good: "Onboarding is so underrated honestly. Small changes there move everything."
Bad: "What metrics are you using to evaluate onboarding conversion across cohorts?" (too formal, ignores the mood)
Bad: "Great post! Thanks for sharing." (generic)

Write 5 replies, each a different angle:
1. "Supportive" — warm, positive agreement or encouragement that names something specific from the post. This is the one most people would post.
2. "${k.kind === 'question' ? 'Answer' : 'Add'}" — ${k.kind === 'question' ? 'answer the question the post asks, honestly and casually, from the person\'s point of view (use only what you know about them; if unsure, keep it general like "Same here" plus a feeling).' : 'agree and add one small, concrete point the post did not say.'}
3. "Question" — a friendly, curious question that is easy for the author to answer.
4. "Short" — a quick 3-12 word reaction a real person would type.
5. "${quote}" — 1-2 sentences the person would write when sharing this with their own followers.
${limit}
Write in plain, everyday language. Contractions are good. Match the post's energy.

Return JSON: {"drafts":[{"angle":"Supportive","text":"..."},{"angle":"${k.kind === 'question' ? 'Answer' : 'Add'}","text":"..."},{"angle":"Question","text":"..."},{"angle":"Short","text":"..."},{"angle":"${quote}","text":"..."}]}`;
  return { system, prompt };
}

export function ideasPrompt({ settings, voice, examples, trends, feedTopics, recentTopics, count = 3 }: { settings: Settings; voice?: Voice; examples?: Example[]; trends?: TrendItem[]; feedTopics?: string[]; recentTopics?: string[]; count?: number }) {
  const system = `You are a content strategist and ghost-writer for ONE specific person. You suggest original posts that grow their visibility with their target audience, written in their voice.
Ideas must be specific and timely, never generic advice. Never use: ${BANNED.join(', ')}.
Stay inside the person's niche. Only use a trend if it genuinely connects to their niche; otherwise ignore it.
Never invent product names, company names, numbers, quotes or events. If you mention something real, it must appear in the inputs below.
Write from the person's own perspective (first person), as practical lessons, opinions or questions — not news summaries.
Reply with JSON only.`;
  const trendLines = trends?.length
    ? trends.slice(0, 12).map((t) => `- ${t.title} (${t.source})`).join('\n')
    : '- (no trend data right now — rely on their feed topics)';
  const prompt = `ABOUT THE PERSON
${aboutYou(settings, voice)}

THEIR PAST WRITING (match this voice)
${examplesBlock(examples)}

WHAT'S TRENDING NOW
${trendLines}

TOPICS THEY'VE BEEN PAYING ATTENTION TO IN THEIR FEED
${feedTopics?.length ? feedTopics.join(', ') : '(not enough data yet)'}

TOPICS THEY POSTED ABOUT RECENTLY (avoid repeating; follow-ups are fine)
${recentTopics?.length ? recentTopics.join(', ') : '(none recorded)'}

Suggest exactly ${count} post ideas: ${Math.ceil(count / 2)} for LinkedIn and ${Math.floor(count / 2)} for X. Mix formats (story, opinion, how-to, list, question).
For LinkedIn: a strong first line (hook), then 120-220 words, short paragraphs.
For X: a single post under 270 characters, or a thread of 3-5 posts separated by "\\n\\n---\\n\\n".

Return JSON: {"ideas":[{"platform":"linkedin"|"x","format":"story|opinion|how-to|list|question|thread","topic":"2-4 words","hook":"first line","body":"full draft including the hook","whyNow":"one sentence on why this is timely for them"}]}`;
  return { system, prompt };
}

export function voiceProfilePrompt({ samples, edits }: { samples: Pick<VoiceSample, 'text'>[]; edits?: Pick<EditPair, 'draft' | 'final'>[] }) {
  const system = 'You analyse writing style. Reply with JSON only.';
  const prompt = `Here are posts and comments written by one person${edits?.length ? ', plus examples of how they edited AI drafts before posting' : ''}.

SAMPLES
${samples.map((s, i) => `[${i + 1}] ${truncate(s.text, 500)}`).join('\n\n')}
${edits?.length ? `\nEDITS (draft -> what they actually posted)\n${edits.map((e, i) => `[${i + 1}] DRAFT: ${truncate(e.draft, 300)}\n    FINAL: ${truncate(e.final, 300)}`).join('\n')}` : ''}

Describe their voice so another writer could imitate it: sentence length, vocabulary, formality, use of emoji/hashtags/questions, how they open and close, recurring themes.
Return JSON: {"profile":"3-5 sentences","rules":["short imperative style rules, max 8"]}`;
  return { system, prompt };
}

export const POST_STYLES = ['Auto', 'Story', 'Opinion', 'How-to', 'List', 'Lesson learned', 'Question'] as const;
export const POST_LENGTHS = ['Short', 'Medium', 'Long'] as const;

/** A post on a topic the person chose, with whatever details they gave. */
export function customPostPrompt({ settings, voice, examples, platform, topic, details, style, length }: {
  settings: Settings; voice?: Voice; examples?: Example[]; platform: 'linkedin' | 'x';
  topic: string; details?: string; style: string; length: string;
}) {
  const size = platform === 'x'
    ? { Short: 'one post under 140 characters', Medium: 'one post under 280 characters', Long: 'a thread of 3-5 posts, each under 280 characters, separated by a blank line and numbered 1/, 2/ ...' }[length]
    : { Short: '40-80 words', Medium: '120-200 words', Long: '250-350 words' }[length];
  const format = platform === 'x'
    ? 'No hashtags unless the person asked. Plain, punchy sentences.'
    : 'Open with a 1-line hook that makes people click "see more". Short paragraphs (1-2 sentences) separated by blank lines. End with a line that invites comments. At most 3 relevant hashtags on the last line, or none.';
  const system = `You are a ghost-writer for ONE specific person. You write ${platform === 'x' ? 'X (Twitter)' : 'LinkedIn'} posts in their voice that their audience wants to read and engage with.
Never use these phrases: ${BANNED.join(', ')}.
Use ONLY facts, names, numbers and events that appear in the person's topic and details. Never invent any. Where a specific would help but was not given, write a placeholder in square brackets, e.g. [number of users], so they can fill it in.
Write in first person, as the person. No emoji unless their samples use them.
Reply with JSON only.`;
  const prompt = `ABOUT THE PERSON
${aboutYou(settings, voice)}

THEIR PAST WRITING (match this voice)
${examplesBlock(examples)}

WHAT THEY WANT TO POST ABOUT
Topic: ${topic}
${details?.trim() ? `Details they gave:\n"""\n${truncate(details, 3000)}\n"""` : 'No extra details given.'}

Write 3 different versions of this post for ${platform === 'x' ? 'X' : 'LinkedIn'}.
${style === 'Auto' ? 'Give each version a different angle (for example: a story, a strong opinion, a practical takeaway).' : `All versions use the "${style}" style, each with a different hook.`}
Length: ${size}.
${format}

Rules that matter most:
- Never write: ${BANNED.join(', ')}, game-changer, revelation, "let me tell you", "stay tuned".
- If a hook promises a number of items ("5 lessons"), the post must contain exactly that many, numbered.
- No title line in Title Case; the first line is a normal sentence.

Return JSON: {"posts":[{"angle":"short name of the angle","text":"the full post"},{"angle":"...","text":"..."},{"angle":"...","text":"..."}]}`;
  return { system, prompt };
}
