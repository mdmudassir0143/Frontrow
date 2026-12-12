// Prompt builders. Output is always JSON so the UI can render it.

import { truncate } from './text';
import type { DraftFeedback, Settings, StoredPost, TrendItem, VoiceSample, EditPair } from './types';
import type { Tone, ToneRead } from './tone';
import { brandBlock, xFunny as xFunnyOf, type Brand } from './brand';
import { PROFESSIONS } from './professions';

/** `card` = the short daily style summary; when present it replaces the long profile, rules and examples. */
type Voice = { profile?: string; rules?: string[]; card?: string };
type Example = Pick<VoiceSample, 'kind' | 'platform' | 'text'>;

const BANNED = [
  'Great post', 'Thanks for sharing', 'So insightful', 'Love this', 'This is so true', 'Couldn\'t agree more',
  'Spot on', 'In today\'s fast-paced world', 'game-changer', 'delve', 'Absolutely!', 'Well said',
];

function aboutYou(s: Settings, voice?: Voice, brand?: Brand, platform?: Platform) {
  const lines = [
    s.name && `Name: ${s.name}`,
    s.niche && `Niche / topics: ${s.niche}`,
    s.audience && `Audience they want to reach: ${s.audience}`,
    s.goals && `Goals: ${s.goals}`,
    s.tone && `Tone: ${s.tone}`,
    s.languages && `Writes in: ${s.languages}`,
    s.avoid && `Never talk about: ${s.avoid}`,
  ].filter(Boolean) as string[];
  if (voice?.card) {
    lines.push(`How they write (style card, learned from their writing, edits and feedback): ${voice.card}`);
  } else {
    if (voice?.profile) lines.push(`Voice profile (learned from their writing): ${voice.profile}`);
    if (voice?.rules?.length) lines.push(`Style rules learned from how they edit drafts:\n- ${voice.rules.join('\n- ')}`);
  }
  const b = brand ? brandBlock(brand, { platform }) : '';
  return b ? `${lines.join('\n')}\n\n${b}` : lines.join('\n');
}

/** How the person's brand shapes replies: their point of view, never a plug. */
const BRAND_RULE = `- Build THEIR BRAND quietly: it shows in WHAT they notice and how they think, never in how they describe themselves. When the post touches one of their pillars or beliefs, reply from that point of view. A reply must never read like a bio, a positioning line or a pitch. Never plug their work, never steer an unrelated post to their topics, never claim experience that is not in their background.`;

/** What real comments sound like. Positive guidance: telling a model only what NOT to do leaves it writing like a model. */
const HUMAN_REPLY = `HOW REAL PEOPLE COMMENT (write exactly like this)
- React to ONE specific thing in the post: a line, a number, a moment, the part most people would skim past. Never summarise or restate the post back to them.
- One thought per reply. No intro, no wrap-up, no moral or lesson at the end.
- Type it the way you'd say it out loud to a colleague: short, plain words, contractions. Starting mid-thought is good ("ha, the part about...", "yeah, ...", "honestly ...", "wait, ...").
- No buzzwords: leverage, landscape, navigate, unlock, elevate, robust, testament, resonate, journey, insightful, invaluable, game-changer, crucial, pivotal.
- No AI patterns: "It's not just X, it's Y", three adjectives in a row, a rhetorical question you then answer, "Great point!" openers, explaining the joke, balancing both sides.
- At most one exclamation mark. Don't tack on "Thoughts?" or "What do you think?". Ask a question only when you'd genuinely want the answer.
- The replies must differ in shape, not just wording: one can be a single line or a fragment, another two sentences.

MAKE IT A CONNECTION, NOT A COMMENT
- Talk to the author like a peer you'd like to know: "you", their specific situation, their first name now and then (not in every reply).
- Show you actually read it. A specific detail beats any amount of praise.
- Relate with a feeling or a general observation ("that first week is always the loudest"), never an invented event from the person's life.
- Leave a door open: something they'd naturally reply to, so the comment can turn into a conversation.`;

/** What a real person's post sounds like, versus a content machine. */
const HUMAN_POST = `WRITE LIKE A PERSON, NOT A CONTENT MACHINE
- Sound like you're telling a friend over coffee: concrete details (a moment, a conversation, a number they gave), plain words, contractions.
- Mix paragraph lengths naturally. No "broetry" (every sentence on its own line for drama), no emoji bullet lists, no 👇.
- Never: "Here's the thing", "Let that sink in", "Read that again", "Unpopular opinion:" (unless it really is), "It's not about X. It's about Y.", three one-word sentences in a row, a rhetorical question you then answer.
- One honest opinion or feeling, including doubt or a mistake. Slightly unpolished beats perfect.
- Speak to the reader as a peer ("you"), so people who relate want to reply or reach out.
- End where the thought ends: a takeaway, a feeling, or a genuine question. Never "Agree?" or "Thoughts?".`;

/** Their other topics, absent from what this is about: name them so the model leaves them out. */
function avoidBlock(avoid?: string[]) {
  return avoid?.length
    ? `\nOFF-TOPIC, NEVER MENTION: ${avoid.join(', ')}. These are the person's other interests; they have nothing to do with this one.\n`
    : '';
}

function examplesBlock(examples?: Example[], max = 600) {
  if (!examples?.length) return 'No writing samples yet.';
  return examples.map((e, i) => `[${i + 1}] (${e.kind} on ${e.platform}) ${truncate(e.text, max)}`).join('\n\n');
}

/** Their own comments first: how someone types replies is the best evidence of how a reply should sound. */
function typingSamples(examples?: Example[]) {
  if (!examples?.length) return 'No writing samples yet.';
  const comments = examples.filter((e) => e.kind === 'comment');
  const picked = [...comments, ...examples.filter((e) => e.kind !== 'comment')].slice(0, comments.length >= 2 ? 4 : 2);
  return picked.map((e) => `- (${e.kind}) ${truncate(e.text, e.kind === 'comment' ? 200 : 240)}`).join('\n');
}

/** "Priya Sharma, PhD" -> "Priya". Nothing for brands, handles or initials. */
export function firstName(author?: string): string {
  const w = (author || '').replace(/^(dr|mr|mrs|ms|prof)\.?\s+/i, '').trim().split(/\s+/)[0] || '';
  return /^[A-Z][a-z'-]{1,20}$/.test(w) ? w : '';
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

/** Instructions for a joke or sarcastic post, with an example on a different topic. */
function toneGuide(t: ToneRead) {
  const about = t.target ? ` It is about: ${t.target}.` : '';
  return t.tone === 'sarcasm'
    ? `THIS POST IS SARCASTIC: it says the opposite of what it means and mocks something.${about}
Do NOT take it literally. Never praise, agree with or explain the literal words. Reply in the same dry, playful spirit.
Example (different topic, never reuse its words). Post: "Love how the smoke alarm cheers me on every time I cook."
Good: "Your most loyal fan, honestly" | Good: "At least someone appreciates your cooking"
Bad: "Remember to test your smoke alarm regularly!" (took it literally)`
    : `THIS POST IS A JOKE.${about} Get the punchline and play along like a friend would.
Do NOT take it literally, do NOT congratulate, do NOT turn it into advice.
Example (different topic). Post: "Me: I'm great at Excel. Interviewer: So you know VLOOKUP? Me: ..."
Good: "The silence after VLOOKUP says it all" | Good: "Pivot tables have entered the chat"
Bad: "Excel skills are really valuable in many jobs." (missed the joke)`;
}

// ---------- Platform vibe ----------
// LinkedIn and X are different rooms. LinkedIn rewards warm, professional, useful replies and posts.
// X rewards humour: wit, sarcasm, hot takes, memes and one-liners. Every prompt below picks its
// instructions from here so both platforms get their own voice from the same person.

type Platform = 'linkedin' | 'x';

/** Posts where humour would be cruel (grief, layoffs, illness...). Both platforms stay sincere. */
export function isSensitive(text: string): boolean {
  return /\b(passed away|rest in peace|\bRIP\b|funeral|condolences|grief|grieving|lost my (mom|dad|mother|father|wife|husband|son|daughter|brother|sister|friend|baby|job)|laid off|layoffs?|got fired|diagnos(ed|is)|cancer|chemo|hospital|miscarriage|suicid|depress|mental health|burn ?out|war\b|shooting|earthquake|flood|tragedy|victims?)\b/i.test(text);
}

const VIBE: Record<Platform, {
  /** Who the replies sound like. */ who: string;
  /** System-prompt rules for this platform. */ rules: string;
  /** A style example on an unrelated post. */ example: string;
  /** How original posts should feel. */ posts: string;
}> = {
  linkedin: {
    who: 'Replies read like a real professional typed them between meetings: warm, casual, specific to the post, the start of a conversation.',
    rules: `- LinkedIn vibe: professional but human. Warm, encouraging, thoughtful. Share a useful insight or experience-based angle.
- Light humour is fine when the post invites it, but never snark, never mock, never edgy.`,
    example: `Post: "Shipped our new onboarding today. Took 3 rewrites."
Good: "ha, third rewrite is always the one where you finally cut the part you were proudest of"
Good: "Congrats on getting it out. What made you scrap the second version?"
Bad: "Congratulations on this milestone! Iteration is key to building great products." (generic praise plus a lesson: reads like a bot)
Bad: "What metrics are you using to evaluate onboarding conversion across cohorts?" (too formal, ignores the mood)`,
    posts: 'LinkedIn vibe: professional, insightful and human. Stories, lessons and opinions that make people stop scrolling and nod.',
  },
  x: {
    who: 'Replies read like a funny, sharp person on X (Twitter) typed them: witty, sarcastic, playful, internet-native. The goal is a reply people like because it made them laugh.',
    rules: `- X vibe: be FUNNY. Wit, dry sarcasm, playful exaggeration, absurd comparisons, self-deprecating jokes and spicy hot takes all work. Corporate or earnest replies flop on X.
- Punch up, never down: joke about the situation, the industry, the absurdity or yourself. Never insult the author, never mean about looks, identity or someone's misfortune.
- Short and punchy beats long. Lowercase and casual internet phrasing ("ngl", "lowkey", "not me...", "the way...") are fine if they fit. No "Congrats on this milestone!" energy.
- The joke must still be about THE POST and make sense to someone who read it.`,
    example: `Post: "Shipped our new onboarding today. Took 3 rewrites."
Good: "rewrite #4 is already loading in your head isn't it"
Good: "3 rewrites is basically a trilogy. waiting for the director's cut"
Bad: "Congratulations on shipping! Iteration is key to great UX." (earnest LinkedIn energy, nobody laughs)`,
    posts: `X vibe: FUNNY first. Observational jokes, dry sarcasm, relatable "me vs reality" moments, spicy hot takes, ironic one-liners and meme formats ("nobody:", "me:", "pov:"). Punchy, casual, internet-native. A point is fine, but delivered with a joke. Never corporate, never a mini-LinkedIn post.`,
  },
};

/** X for someone whose X persona isn't about humour: short and sharp, their persona sets the tone. */
const X_PLAIN: typeof VIBE['x'] = {
  who: 'Replies read like a sharp, real person on X typed them: short, direct, specific to the post, in the persona described in THEIR BRAND.',
  rules: `- X vibe: short and punchy, casual and direct. No corporate tone, no LinkedIn-style congratulations.
- Follow their X persona from THEIR BRAND for tone. Humour only if the post invites it.`,
  example: `Post: "Shipped our new onboarding today. Took 3 rewrites."
Good: "third rewrite is usually where the real user shows up. nice work"
Bad: "Congratulations on this amazing milestone! Iteration is key." (corporate, generic)`,
  posts: 'X vibe: short, punchy and opinionated, in the persona described in THEIR BRAND. Casual, internet-native, never a shortened LinkedIn post.',
};

/** The same post-kind hints, but tuned for X's humour. */
const X_KIND_GUIDE: Record<ReturnType<typeof postKind>['kind'], string> = {
  question: 'The post asks the audience something. Answer it, but make the answer funny: an exaggerated, ironic or brutally honest take.',
  casual: 'A casual post. Riff on it like a funny mutual would: a quick witty or sarcastic observation.',
  announcement: 'An announcement or win. Hype them up with a joke instead of formal congrats (a playful roast of the grind, a funny "what\'s next").',
  story: 'A personal story. React to the funniest or most relatable moment in it with a joke.',
  opinion: 'An opinion. A sharper or funnier hot take on it, or a sarcastic agreement that adds a twist.',
  educational: 'A tips / lessons post. A witty reaction to the most relatable point, or a funny "the real lesson is..." twist.',
};

const KIND_GUIDE: Record<ReturnType<typeof postKind>['kind'], string> = {
  question: 'The post asks the audience something. The best replies simply ANSWER it, warmly and honestly, like a friend would, then add one small detail.',
  casual: 'This is a casual, conversational post. Reply like a real person scrolling: relaxed, friendly, short. Agreeing and adding a tiny observation is perfect. Do not lecture.',
  announcement: 'This is an announcement or milestone. Congratulate the way a friend would ("congrats, ..." / "huge, ..."), tied to the specific thing, then one real detail or question. Never a formal note.',
  story: 'This is a personal story. React to the specific moment in it, relate briefly, be kind.',
  opinion: 'This is an opinion. Agree with a reason of your own, push back a little, or ask about the case where it breaks. Sound like a peer, not a fan.',
  educational: 'This is a how-to or lessons post. Say which point landed for you and why, add one practical tip, or ask a follow-up.',
};

export type CommentMode = 'quick' | 'more' | 'all';

/**
 * Which reply angles to write. Quick = the one most people would post, plus the best second.
 * `onBrand`: the post touches one of their pillars or beliefs, so "Your take" (their point of view) is
 * one of the two quick replies. `xFunny: false`: their X persona isn't about humour.
 */
export function commentAngles(platform: 'linkedin' | 'x', text: string, mode: CommentMode, tone?: Tone, { onBrand = false, xFunny = true }: { onBrand?: boolean; xFunny?: boolean } = {}): string[] {
  const base = anglesFor(platform, text, mode === 'quick' ? 'quick' : 'all', tone, xFunny);
  if (!onBrand || tone === 'joke' || tone === 'sarcasm') return mode === 'more' ? anglesFor(platform, text, 'more', tone, xFunny) : base;
  const all = anglesFor(platform, text, 'all', tone, xFunny);
  const quick = [anglesFor(platform, text, 'quick', tone, xFunny)[0], 'Your take'];
  if (mode === 'quick') return quick;
  const full = [...quick, ...all.filter((a) => !quick.includes(a))];
  return mode === 'more' ? full.filter((a) => !quick.includes(a)) : full;
}

function anglesFor(platform: 'linkedin' | 'x', text: string, mode: CommentMode, tone: Tone | undefined, xFunny: boolean): string[] {
  const pick = (quick: string[], all: string[]) => (mode === 'quick' ? quick : mode === 'more' ? all.filter((a) => !quick.includes(a)) : all);
  if (tone === 'joke' || tone === 'sarcasm') {
    // Playful posts get playful replies: no literal "Supportive" praise.
    const quick = ['Play along', tone === 'joke' ? 'Witty' : 'Dry one-liner'];
    const all = [...quick, platform === 'x' ? 'Roast' : 'Relatable', 'Short', platform === 'x' ? 'Quote post' : 'Repost with your take'];
    return pick(quick, all);
  }
  // X is funny by default, even on serious posts, unless humour would be cruel.
  if (platform === 'x' && xFunny && !isSensitive(text)) {
    return pick(['Witty', 'Sarcastic'], ['Witty', 'Sarcastic', 'Hot take', 'Relatable', 'Short', 'Quote post']);
  }
  const k = postKind(text);
  const second = k.kind === 'question' ? 'Answer' : 'Short';
  const all = ['Supportive', k.kind === 'question' ? 'Answer' : 'Add', 'Question', 'Short', platform === 'x' ? 'Quote post' : 'Repost with your take'];
  const quick = ['Supportive', second];
  if (mode === 'quick') return quick;
  if (mode === 'more') return all.filter((a) => !quick.includes(a));
  return all;
}

const ANGLE_GUIDE: Record<string, string> = {
  'Play along': 'go along with the joke as if you were in on it, riff on the punchline. Short, friendly, funny.',
  Witty: 'a clever, funny one-liner with an unexpected twist on the post. No explaining the joke.',
  Sarcastic: 'dry, deadpan sarcasm about the situation or the industry (never at the author). Says the obvious opposite with a straight face.',
  'Hot take': 'a short, confident, slightly spicy opinion on the post\'s topic that people will want to quote. Funny, not hostile.',
  Roast: 'a light, affectionate roast of the situation in the post, the kind friends trade. Never mean.',
  'Dry one-liner': 'a deadpan one-liner in the same sarcastic spirit, gently poking at what the post mocks.',
  Relatable: 'a short "this is so true" reaction with a tiny relatable detail, still in the joke\'s spirit.',
  'Your take': 'their own point of view on the post, from THEIR BRAND (a belief they hold, or how they think about this), with one concrete reason. Agree or push back. Sounds like a peer chatting, not a positioning statement.',
  Supportive: 'warm agreement that names one specific thing from the post, said casually like a colleague, not a cheerleader. The reply most people would post.',
  Answer: 'answers the question the post asks, honestly and casually. Only use what is known about the person; if unsure, a general "same here" plus a feeling is fine.',
  Add: 'agrees and adds one small, concrete point the post did not say.',
  Question: 'a curious question about THEIR specific situation that they would enjoy answering. Not a generic "what do you think?".',
  Short: 'a quick 3-12 word reaction a real person would type.',
  'Quote post': '1-2 sentences the person would write when sharing this with their own followers.',
  'Repost with your take': '1-2 sentences the person would write when sharing this with their own followers.',
};

/**
 * Comment prompt. The system message holds everything that is the same for every post (rules,
 * the person, the tone example) so Ollama can reuse it from cache; the post comes last.
 */
export function commentPrompt({ settings, voice, examples, post, humanExamples, mode = 'quick', already = [], feedback, whatWorks, tone, avoid, brand, target, angle }: {
  /** Background terms the post doesn't mention (see leakedTerms). */
  avoid?: string[];
  /** Their brand brain. */
  brand?: Brand;
  /** The author is someone they want a relationship with: which kind (from brand.connections). */
  target?: string | null;
  /** The pillar or belief this post touches (from brandAngle). */
  angle?: string | null;
  settings: Settings; voice?: Voice; examples?: Example[]; feedback?: DraftFeedback;
  /** Joke / sarcasm / serious, decided before drafting (see lib/tone.ts). */
  tone?: ToneRead;
  /** From "Did it work?": which reply styles get them likes and author replies. */
  whatWorks?: string;
  post: Pick<StoredPost, 'platform' | 'author' | 'authorHeadline' | 'text' | 'comments'>;
  /** Comments by other people that got likes: style reference only. */
  humanExamples?: { text: string; likes: number }[];
  mode?: CommentMode;
  /** Drafts already shown, so "more" doesn't repeat them. */
  already?: { angle: string; text: string }[];
}) {
  const k = postKind(post.text);
  const x = post.platform === 'x';
  const funnyX = brand ? xFunnyOf(brand) : true;
  const angles = commentAngles(post.platform, post.text, mode, tone?.tone, { onBrand: !!angle, xFunny: funnyX });
  const playful = tone?.tone === 'joke' || tone?.tone === 'sarcasm';
  const sensitive = isSensitive(post.text);
  // On X every reply is funny unless the post is sensitive or their X persona isn't about humour.
  const funny = playful || (x && funnyX && !sensitive);
  const vibe = x && !funnyX ? X_PLAIN : VIBE[post.platform];

  // ---- static: identical for every post on this platform, so it is cached between requests ----
  const system = `You write ${x ? 'X (Twitter)' : 'LinkedIn'} replies for ONE specific person, in their voice. ${vibe.who}

ABOUT THE PERSON
${aboutYou(settings, voice, brand, post.platform)}

HARD RULES
- Never invent anything about the person: no projects, companies, wallets, tokens, holdings, numbers, clients, launches or events unless they appear in ABOUT THE PERSON.
- Never introduce products, tickers or technical terms that are not in the post itself.
- Reply to THE POST only. The person's past writing is for voice only; never mention its topics.
- Stay on the post's own topic. Only bring up the person's niche if the post is already about it.
${brand ? `${BRAND_RULE}\n` : ''}- Read the tone. If the post is a joke, meme or sarcastic, reply in the same spirit (play along, or add a dry one-liner). Never take sarcasm literally or praise what it is mocking.
- Never use: ${BANNED.join(', ')}.
- Talk to the author ("you"), never about them in the third person. No hashtags.
- Plain everyday language, contractions are good, match the post's energy. No em dashes or semicolons.
${vibe.rules}
- If the post is about grief, illness, layoffs or a tragedy, drop all jokes and be kind and sincere.

${HUMAN_REPLY}

TONE EXAMPLE (a different post, for style only)
${vibe.example}
${feedbackBlock(feedback, whatWorks, !!voice?.card)}
Reply with JSON only: {"drafts":[{"angle":"...","text":"..."}]}`;

  // ---- dynamic: depends on this post ----
  // Kept short on purpose: every token here is read by the model before it writes a word.
  const existing = (post.comments || []).filter((c) => c.text.trim()).slice(0, 4);
  const human = (humanExamples || []).slice(0, 2);
  const limit = k.short
    ? (x ? 'Under 140 characters each.' : '1-2 short sentences each.')
    : (x ? 'Under 240 characters each.' : '1-3 sentences each, under 350 characters.');
  const own = typingSamples(examples);
  const first = firstName(post.author);
  const prompt = `HOW THE PERSON ACTUALLY TYPES (copy the rhythm, length, punctuation and capitalisation; never the topics)
${own}
${human.length ? `\nREAL COMMENTS THAT GOT LIKES (tone only)\n${human.map((c) => `- ${truncate(c.text, 160)}`).join('\n')}\n` : ''}
THE POST (${x ? 'X' : 'LinkedIn'}) by ${post.author || 'someone'}${post.authorHeadline ? `, ${truncate(post.authorHeadline, 80)}` : ''}${first && !x ? ` (first name: ${first})` : ''}
"""
${truncate(post.text, 1200)}
"""
${existing.length ? `\nOTHER PEOPLE'S COMMENTS (don't repeat them)\n${existing.map((c) => `- ${truncate(c.text, 160)}`).join('\n')}\n` : ''}
${playful ? toneGuide(tone!) : sensitive ? `${KIND_GUIDE[k.kind]} This post is sensitive: no jokes, no sarcasm.` : x && funnyX ? X_KIND_GUIDE[k.kind] : KIND_GUIDE[k.kind]}${funny && x ? ' At most one emoji, only if it lands the joke (like 💀 or 😭).' : !k.emoji && !playful ? ' No emoji.' : ''}
${angle ? `\nThis post touches their brand ("${truncate(angle, 120)}"): let their point of view on it come through.` : ''}${target ? `\nThe author is one of the people they want to build relationships with (${target}${brand?.connectionIntent ? `, for: ${truncate(brand.connectionIntent, 80)}` : ''}). Write replies that open a real conversation with them: a peer-level thought they would want to answer. No flattery, no pitch.` : ''}
${avoidBlock(avoid)}${already.length ? `\nAlready suggested (write different ones):\n${already.map((d) => `- ${d.text}`).join('\n')}\n` : ''}
Write ${angles.length} replies to THE POST:
${angles.map((a, i) => `${i + 1}. "${a}": ${ANGLE_GUIDE[a]}`).join('\n')}
${limit}${angles.length > 1 ? ' Make them different lengths and shapes.' : ''}
Before answering, check each reply: it must not claim the person owns, holds, invested in, built or did anything that is not in ABOUT THE PERSON.

Return JSON: {"drafts":[${angles.map((a) => `{"angle":"${a}","text":"..."}`).join(',')}]}`;
  return { system, prompt };
}

export function ideasPrompt({ settings, voice, examples, trends, feedTopics, recentTopics, count = 3, brand }: { settings: Settings; voice?: Voice; examples?: Example[]; trends?: TrendItem[]; feedTopics?: string[]; recentTopics?: string[]; count?: number; brand?: Brand }) {
  const funnyX = brand ? xFunnyOf(brand) : true;
  const xVibe = funnyX ? VIBE.x : X_PLAIN;
  const system = `You are a personal-brand strategist and ghost-writer for ONE specific person. You suggest original posts that build THEIR BRAND with the people they want to reach: each post should make people link the person with their pillars and point of view. Written in their voice.
Ideas must be specific and timely, never generic advice. Never use: ${BANNED.join(', ')}.
Stay inside the person's niche. Only use a trend if it genuinely connects to their niche; otherwise ignore it.
Never invent product names, company names, numbers, quotes or events. If you mention something real, it must appear in the inputs below.
Write from the person's own perspective (first person), as practical lessons, opinions or questions — not news summaries.

${HUMAN_POST}${brand ? `
Every idea serves one of their content pillars (or their positioning if they have no pillars) and argues from their beliefs and way of thinking. Spread the ideas across different pillars. Use only experience that is in their background.` : ''}
Reply with JSON only.`;
  const trendLines = trends?.length
    ? trends.slice(0, 12).map((t) => `- ${t.title} (${t.source})`).join('\n')
    : '- (no trend data right now — rely on their feed topics)';
  const prompt = `ABOUT THE PERSON
${aboutYou(settings, voice, brand)}

THEIR PAST WRITING (match this voice: their words, rhythm and how they open and close)
${examplesBlock(examples)}

WHAT'S TRENDING NOW
${trendLines}

TOPICS THEY'VE BEEN PAYING ATTENTION TO IN THEIR FEED
${feedTopics?.length ? feedTopics.join(', ') : '(not enough data yet)'}

TOPICS THEY POSTED ABOUT RECENTLY (avoid repeating; follow-ups are fine)
${recentTopics?.length ? recentTopics.join(', ') : '(none recorded)'}

Suggest exactly ${count} post ideas: ${Math.ceil(count / 2)} for LinkedIn and ${Math.floor(count / 2)} for X. The two platforms need DIFFERENT vibes:
- LinkedIn (formats: story, opinion, how-to, list, question): ${VIBE.linkedin.posts}${brand?.linkedinPersona ? ` Their LinkedIn persona: ${truncate(brand.linkedinPersona, 160)}.` : ''} A first line that sounds like the start of a conversation, not a headline, then 120-220 words.
- X (formats: ${funnyX ? 'joke, sarcasm, hot-take, meme, thread' : 'hot-take, opinion, question, thread'}): ${xVibe.posts}${brand?.xPersona ? ` Their X persona: ${truncate(brand.xPersona, 160)}.` : ''} A single post under 270 characters, or a${funnyX ? ' funny' : 'n'} thread of 3-5 posts separated by "\\n\\n---\\n\\n". Never a shortened LinkedIn post.

Return JSON: {"ideas":[{"platform":"linkedin"|"x","format":"story|opinion|how-to|list|question|joke|sarcasm|hot-take|meme|thread","topic":"2-4 words","hook":"first line","body":"full draft including the hook","whyNow":"one sentence on why this is timely for them"${brand ? ',"pillar":"which of their content pillars this builds"' : ''}}]}`;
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
export const X_POST_STYLES = ['Auto', 'Funny', 'Sarcastic', 'Hot take', 'Meme format', 'Relatable', 'Question'] as const;
/** The style pills for each platform: X gets humour styles. */
export const postStyles = (platform: Platform): readonly string[] => (platform === 'x' ? X_POST_STYLES : POST_STYLES);

const X_STYLE_GUIDE: Record<string, string> = {
  Funny: 'an observational joke with a surprising punchline',
  Sarcastic: 'dry, deadpan sarcasm that says the opposite of what it means, aimed at the situation or industry',
  'Hot take': 'a confident, spicy, quotable opinion with a funny edge',
  'Meme format': 'a text meme format like "nobody:\\nme:", "pov:", "me: ... also me: ...", or "tell me X without telling me X"',
  Relatable: 'a painfully relatable "me vs reality" moment from the topic',
  Question: 'a funny or provocative question that makes people want to reply',
};
export const POST_LENGTHS = ['Short', 'Medium', 'Long'] as const;

/** A post on a topic the person chose, with whatever details they gave. */
export function customPostPrompt({ settings, voice, examples, platform, topic, details, style, length, avoid, brand }: {
  /** Background terms the topic and details don't mention (see leakedTerms). */
  avoid?: string[];
  brand?: Brand;
  settings: Settings; voice?: Voice; examples?: Example[]; platform: 'linkedin' | 'x';
  topic: string; details?: string; style: string; length: string;
}) {
  const size = platform === 'x'
    ? { Short: 'one post under 140 characters', Medium: 'one post under 280 characters', Long: 'a thread of 3-5 posts, each under 280 characters, separated by a blank line and numbered 1/, 2/ ...' }[length]
    : { Short: '40-80 words', Medium: '120-200 words', Long: '250-350 words' }[length];
  const x = platform === 'x';
  const funnyX = brand ? xFunnyOf(brand) : true;
  const serious = isSensitive(`${topic} ${details || ''}`) || (x && !funnyX);
  const format = x
    ? `No hashtags unless the person asked. Punchy, casual, internet-native. Lowercase is fine. ${serious ? 'The topic is sensitive, so be sincere, not jokey.' : 'Every version must be genuinely funny: the joke is the point, not decoration.'}`
    : 'Open with a first line that makes people want to read on, written like you would say it, not a headline. Short paragraphs separated by blank lines, but not one sentence per line. No hashtags unless their samples use them, then at most 2 on the last line.';
  const angles = style === 'Auto'
    ? (x && !serious
      ? 'Give each version a different kind of humour: 1) a witty observational joke, 2) dry sarcasm, 3) a spicy hot take or meme format.'
      : 'Give each version a different angle (for example: a story, a strong opinion, a practical takeaway).')
    : `All versions use the "${style}" style${X_STYLE_GUIDE[style] && x ? ` (${X_STYLE_GUIDE[style]})` : ''}, each with a different hook.`;
  const system = `You are a ghost-writer for ONE specific person. You write ${x ? 'X (Twitter)' : 'LinkedIn'} posts in their voice that their audience wants to read and engage with.
${(x && !funnyX ? X_PLAIN : VIBE[platform]).posts}${brand ? `
Write it from THEIR point of view: their beliefs and way of thinking (THEIR BRAND) where they fit the topic, so the post builds how they want to be known.` : ''}
Never use these phrases: ${BANNED.join(', ')}.
Use ONLY facts, names, numbers and events that appear in the person's topic and details. Never invent any. Where a specific would help but was not given, write a placeholder in square brackets, e.g. [number of users], so they can fill it in.
Write in first person, as the person. ${x ? 'At most one emoji per post, only if it helps the joke.' : 'No emoji unless their samples use them.'}

${HUMAN_POST}
Reply with JSON only.`;
  const prompt = `ABOUT THE PERSON
${aboutYou(settings, voice, brand, platform)}

THEIR PAST WRITING (match the VOICE only: never reuse its topics, products, names or terms)
${examplesBlock(examples)}

WHAT THEY WANT TO POST ABOUT (the post is about this and NOTHING else)
Topic: ${topic}
${details?.trim() ? `Details they gave:\n"""\n${truncate(details, 3000)}\n"""` : 'No extra details given.'}

Write 3 different versions of this post for ${platform === 'x' ? 'X' : 'LinkedIn'}.
${angles}
Length: ${size}.
${format}

Rules that matter most:
- Stay 100% on the topic above. Do not bring in the person's niche, past topics, products or projects unless the topic or details mention them.${avoid?.length ? `\n- Never mention: ${avoid.join(', ')} (unrelated to this topic).` : ''}
- Never write: ${BANNED.join(', ')}, game-changer, revelation, "let me tell you", "stay tuned".
- If a hook promises a number of items ("5 lessons"), the post must contain exactly that many, numbered.
- No title line in Title Case; the first line is a normal sentence.

Return JSON: {"posts":[{"angle":"short name of the angle","text":"the full post"},{"angle":"...","text":"..."},{"angle":"...","text":"..."}]}`;
  return { system, prompt };
}

export const REWRITES = ['Natural', 'Shorter', 'Warmer', 'Funnier', 'Expert', 'Question'] as const;
export type RewriteAction = typeof REWRITES[number] | 'Polish';

const REWRITE_GUIDE: Record<RewriteAction, string> = {
  Natural: 'Make it sound like a real person typed it quickly: plainer words, drop any polish, filler or wrap-up, one thought, casual rhythm. Keep the meaning. Usually a bit shorter.',
  Shorter: 'Make it shorter, about half the length. Keep the core point and the friendliness.',
  Warmer: 'Make it warmer and more personal: talk to the author directly about their specific situation, like a peer who wants to know them. Still sincere, never gushing.',
  Funnier: 'Add a light, playful touch, like a friendly understatement or a relatable joke about the situation in the post. It must still make complete sense and keep the original point. If no good joke fits, just make it more playful.',
  Expert: 'Make it sound more knowledgeable by using more precise wording about the post\'s topic. Only mention a fact if it is widely known and certainly true. Never invent numbers, names, product versions or experiences.',
  Question: 'Write ONLY one short, genuine, easy-to-answer question to the author. It will be added after the reply above, so do not repeat the reply.',
  Polish: 'This is the person\'s OWN rough reply. Fix grammar and spelling, make it clear and natural. Keep their words, meaning, opinion and tone as much as possible. Do not add new claims, ideas or praise.',
};

/** Rewrite one reply (a draft, or the person's own text for Polish). */
export function rewritePrompt({ settings, voice, text, action, post, sources, verdict, tone, avoid, brand }: {
  /** Background terms neither the reply nor the post mention. */
  avoid?: string[];
  brand?: Brand;
  settings: Settings; voice?: Voice; text: string; action: RewriteAction;
  post?: Pick<StoredPost, 'platform' | 'author' | 'text'>;
  /** Evidence for a factual claim in the reply (Polish only); the best one first. */
  sources?: { title: string; snippet: string }[];
  /** Decided in code by judgeClaim. */
  verdict?: 'supported' | 'partly' | 'unsupported' | 'unknown';
  /** The post's tone, so a playful post gets a playful polish. */
  tone?: Tone;
}) {
  const checking = action === 'Polish' && !!sources?.length && !!verdict;
  const xFunny = post?.platform === 'x' && !isSensitive(post.text) && !checking && (!brand || xFunnyOf(brand));
  const system = `You edit social media replies for ONE specific person so they sound like that person typed them. The person is REPLYING to someone else's post; they are not its author, so never write as if they made, built or launched what the post describes. If the post is sarcastic or a joke, read it that way and never praise what it mocks. Plain, natural language, the way people actually type replies: contractions, short words, one thought, no wrap-up, at most one exclamation mark, no buzzwords. Never use: ${BANNED.join(', ')}. No hashtags, no em dashes. Never invent anything about the person.
${xFunny ? 'This is a reply on X, where witty, sarcastic and playful replies do best. Keep the humour and edge; never make it earnest or corporate.' : post?.platform === 'linkedin' ? 'This is a reply on LinkedIn: warm, professional and human.' : ''}

ABOUT THE PERSON
${aboutYou(settings, voice, brand, post?.platform)}

Reply with JSON only: {"drafts":[{"angle":"...","text":"..."}]}`;
  const prompt = `${post ? `THE POST (${post.platform === 'x' ? 'X' : 'LinkedIn'}) by ${post.author || 'someone'}\n"""\n${truncate(post.text, 900)}\n"""\n\n` : ''}THE REPLY
"""
${truncate(text, 1200)}
"""

${checking ? `FACT CHECK (already done; trust it)
${verdict === 'supported' ? `Their claim is CONFIRMED by this source: "${truncate(sources![0].snippet, 300)}"
Back their point with ONE concrete detail from that sentence (keep names and years exactly).`
    : `Their claim could not be confirmed. Keep their point but add no facts, names, numbers or years.`}
The reply is THEIR point, not the post's: keep their meaning, never merge it into the post's claim.
Start directly with their point (no "That's a good idea", "Great point" or similar). Write about the subject in the third person ("Zephyr has..."), never "we", unless ABOUT THE PERSON says they work there. If the post is sarcastic or mocking, their reply is a counterpoint to it: do not agree with the post's literal words.

` : ''}${action === 'Polish' ? POLISH_TASK(text, !!post, tone, xFunny) : REWRITE_GUIDE[action]}
${post?.platform === 'x' ? 'Keep it under 280 characters.' : ''}${avoidBlock(avoid)}

Return JSON: ${action === 'Polish'
    ? '{"drafts":[{"angle":"Clear","text":"..."},{"angle":"Engaging","text":"..."}]}'
    : `{"drafts":[{"angle":"${action}","text":"..."}]}`}`;
  return { system, prompt };
}

/** What someone meant by their rough reply. Decides how Polish improves it. */
export function replyIntent(text: string): 'question' | 'congrats' | 'disagree' | 'thanks' | 'remark' {
  const t = text.trim().toLowerCase();
  if (/\b(disagree|don'?t agree|not sure|doubt|won'?t work|doesn'?t work|can'?t afford|isn'?t|aren'?t|wrong|overrated|but)\b/.test(t)) return 'disagree';
  if (/\b(congrat|congrats|well done|kudos|proud of|amazing|awesome|great news)\b/.test(t)) return 'congrats';
  if (/\b(thank|thanks|thx)\b/.test(t)) return 'thanks';
  if (/\?$/.test(t) || /^(who|what|when|where|why|how|will|would|can|could|is|are|do|does|did|should|any|which)\b/.test(t)) return 'question';
  return 'remark';
}

const INTENT_TASK: Record<ReturnType<typeof replyIntent>, string> = {
  question: 'They are asking a question. Write one short warm line that reacts to the post, then ask THE SAME question clearly and politely. Ask nothing else.',
  congrats: 'They are congratulating. Write a warm, specific congratulation that names what it is for (from the post). One or two sentences. No questions, no invitations.',
  disagree: 'They disagree. Keep their stance and their reason, say it politely and clearly, and acknowledge the post\'s point first in a few words. Do not soften it into agreement.',
  thanks: 'They are thanking the author. Say thanks warmly and mention what for (from the post). One or two sentences.',
  remark: 'Keep their point and make it a clear, natural, friendly reply of one or two sentences.',
};

/** Polish → "Improved": the best version of what they meant. (Light touch is done in code.) */
const POLISH_TASK = (text: string, hasPost: boolean, tone?: Tone, xFunny = false) => `THE REPLY above is the person's OWN rough reply. Write 2 better versions of what THEY mean.
${INTENT_TASK[replyIntent(text)]}
1. "Clear": stay close to their own words. Fix grammar, make it smooth and natural. Same length or a little longer.
2. "Engaging": same point, but more likely to get a response: ${hasPost ? 'tie it to one concrete detail from the post, or ' : ''}end with a short, easy question to the author.
${tone === 'joke' || tone === 'sarcasm' ? 'The post is a joke/sarcastic, so keep both versions light and playful. Never take the post literally.\n' : xFunny ? 'This is X: keep both versions witty and playful, and make "Engaging" land a joke or sarcastic twist instead of a plain question.\n' : ''}Both: keep their meaning and stance exactly. Do not add facts, numbers, experiences, plans or claims about the person that are not in their reply. Never repeat or quote sentences from the post. Normal sentence case.`;

/** Turn 👍/👎 and rewrite habits into lines for the comment prompt. */
export function feedbackBlock(f?: DraftFeedback, whatWorks = '', hasCard = false): string {
  if (hasCard) return whatWorks ? `\nWHAT THEY TOLD US ABOUT PAST DRAFTS\n${whatWorks}\n` : '';
  if (!f && !whatWorks) return '';
  f ??= { liked: [], disliked: [], rewrites: {} };
  const lines: string[] = whatWorks ? [whatWorks] : [];
  const habit: Record<string, string> = {
    Shorter: 'They usually want replies shorter than you would write.',
    Warmer: 'They like replies warmer and more personal.',
    Funnier: 'They like a light touch of humour.',
    Expert: 'They like replies that show expertise with a precise detail.',
    Question: 'They like ending with a question to the author.',
  };
  const total = Object.values(f.rewrites).reduce((a, b) => a + b, 0);
  for (const [k, n] of Object.entries(f.rewrites)) if (n >= 3 && n / Math.max(total, 1) >= 0.25 && habit[k]) lines.push(`- ${habit[k]}`);
  const liked = f.liked.slice(-2), disliked = f.disliked.slice(-2);
  if (liked.length) lines.push(`Replies they liked (aim for this):\n${liked.map((d) => `- ${truncate(d.text, 140)}`).join('\n')}`);
  if (disliked.length) lines.push(`Replies they rejected (avoid this style):\n${disliked.map((d) => `- ${truncate(d.text, 140)}`).join('\n')}`);
  return lines.length ? `\nWHAT THEY TOLD US ABOUT PAST DRAFTS\n${lines.join('\n')}\n` : '';
}

/** Compress what we know about their writing into a short card used by every reply prompt. */
export function styleCardPrompt({ profile, rules, liked, disliked, habits, samples }: {
  profile?: string; rules: string[]; liked: string[]; disliked: string[]; habits: string[]; samples: string[];
}) {
  return {
    system: 'You summarise how ONE person writes social media replies, so another writer can imitate them. Reply with JSON only.',
    prompt: `${profile ? `Voice profile:\n${profile}\n\n` : ''}${rules.length ? `Style rules:\n- ${rules.join('\n- ')}\n\n` : ''}${habits.length ? `Habits:\n- ${habits.join('\n- ')}\n\n` : ''}${liked.length ? `Replies they liked:\n- ${liked.map((t) => truncate(t, 160)).join('\n- ')}\n\n` : ''}${disliked.length ? `Replies they rejected:\n- ${disliked.map((t) => truncate(t, 160)).join('\n- ')}\n\n` : ''}${samples.length ? `Some of their own writing:\n- ${samples.map((t) => truncate(t, 200)).join('\n- ')}\n\n` : ''}Write a style card of at most 70 words: tone, typical length, sentence style, punctuation and emoji habits, words or phrases they use, what they like in replies and what to avoid. Plain sentences, no examples copied, no names.
Return JSON: {"card":"..."}`,
  };
}

/** Suggest Frontrow settings from the person's own profile. */
export function profileSetupPrompt(p: { platform: 'linkedin' | 'x'; name: string; headline: string; about: string; posts: string[] }) {
  return {
    system: 'You set up a writing assistant for ONE person from their own social media profile. Only use what the profile says. Reply with JSON only.',
    prompt: `${p.platform === 'x' ? 'X' : 'LinkedIn'} profile
Name: ${p.name}
Headline / bio: ${truncate(p.headline, 300)}
${p.about ? `About: ${truncate(p.about, 1200)}\n` : ''}${p.posts.length ? `Recent posts:\n${p.posts.slice(0, 4).map((t) => `- ${truncate(t, 300)}`).join('\n')}\n` : ''}
Fill in:
- niche: 3-6 topics they post about, comma separated, short (e.g. "developer tools, open source, Rust")
- audience: who they want to reach, one short phrase
- goals: what they seem to want from posting, one short phrase
- tone: how they write, 3-5 words
- positioning: one line on what they want to be known for, from their headline and about
- story: their real background and proof points in 1-3 sentences, ONLY facts the profile states (roles, companies, things built). Empty if none.
- pillars: 3-5 themes they post about, one per line
- connections: the kinds of people they seem to want to connect with, comma separated
- profession: the ONE id that fits best: ${PROFESSIONS.map((p) => `${p.id} (${p.label})`).join(', ')}. Use "" if none fits.
Return JSON: {"niche":"...","audience":"...","goals":"...","tone":"...","positioning":"...","story":"...","pillars":"...","connections":"...","profession":"..."}`,
  };
}
