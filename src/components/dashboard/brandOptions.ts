// Ready-made choices for the Brand page. Pick from these or type your own.
// No commas inside an option: comma-separated fields would read it back as two.
import type { OptionGroup } from './MultiSelect';

export const CONNECTIONS: OptionGroup[] = [
  { group: 'Leaders', items: ['Founder', 'CEO', 'CTO', 'CPO', 'VP Engineering', 'Head of Product', 'Engineering manager', 'Head of Marketing'] },
  { group: 'Builders', items: ['Software engineer', 'AI engineer', 'Product manager', 'Designer', 'Data scientist', 'Indie hacker', 'Developer advocate'] },
  { group: 'Money and hiring', items: ['Investor', 'VC', 'Angel investor', 'Recruiter', 'Hiring manager'] },
  { group: 'Voices', items: ['Creator', 'Researcher', 'Journalist', 'Community builder', 'Podcaster'] },
];

export const INTENTS = [
  'Clients', 'Customers', 'Peers to learn from', 'Collaborators', 'A co-founder', 'Investors', 'Job offers',
  'Hiring talent', 'Mentors', 'Partnerships', 'Speaking invites',
];

export const MOTIVATIONS = [
  'Get clients or freelance work', 'Get hired', 'Raise funding', 'Grow my audience', 'Build authority in my niche',
  'Launch a product', 'Recruit for my team', 'Build a community', 'Learn in public', 'Get speaking invites', 'Find a co-founder',
];

export const COMMON_PILLARS = [
  'Lessons from building', 'Behind the scenes', 'Career growth', 'Leadership', 'Industry trends', 'How-to guides',
  'Productivity', 'Startups', 'Tools I use', 'Mistakes and failures',
];

export const THINKING = [
  'First principles', 'Data over opinions', 'Story first', 'Contrarian', 'Practical how-to', 'Systems thinking',
  'Asks sharp questions', 'Makes complex things simple', 'Long-term view', 'Hands-on builder view', 'Learns from failures',
];

export const PERSONALITY = [
  'Curious', 'Direct', 'Warm', 'Witty', 'Dry humour', 'Generous', 'Humble', 'Bold', 'Optimistic', 'Analytical',
  'Calm', 'Energetic', 'Honest', 'Playful', 'Thoughtful',
];

export const DOS = [
  'Share real numbers', 'Credit others', 'Admit mistakes', 'Teach something useful', 'Tell stories', 'Ask questions',
  'Keep it short', 'Use plain language', 'Show behind the scenes', 'Give a clear opinion',
];

export const DONTS = [
  'Hype', 'Humblebrags', 'Engagement bait', 'Dunking on people', 'Politics', 'Jargon', 'Hashtag spam',
  'Emoji overload', 'Self-promotion in comments', 'Clickbait hooks', 'Generic praise',
];

export const LINKEDIN_PERSONAS = [
  'Experienced practitioner', 'Friendly expert', 'Thought leader', 'Storyteller', 'Helpful teacher',
  'Founder sharing the journey', 'Building in public', 'Industry analyst', 'Warm and encouraging',
];

/** "funny" options keep X replies humorous; the others turn the default jokes off (see xFunny). */
export const X_PERSONAS = [
  'Funny and witty', 'Dry humour', 'Hot takes', 'Meme-friendly', 'Building in public', 'Sharp and direct',
  'Helpful explainer', 'Calm observer', 'Straight talk with no jokes',
];

export const POSITIONING_STARTERS = [
  { label: 'The [role] who…', text: 'The [role] who helps [audience] [achieve outcome]' },
  { label: 'I help…', text: 'I help [audience] [get result] without [common pain]' },
  { label: '[Role] writing about…', text: '[Role] writing about [topic] for [audience]' },
];

export const STORY_STARTERS = [
  { label: 'Years + result', text: '[N] years in [field]. Built [thing] used by [who or how many].' },
  { label: 'Before → now', text: 'Previously [role] at [company]. Now [what you do].' },
  { label: 'Proud of', text: 'Proudest result: [what happened, with a number].' },
];

export const AUDIENCE_STARTERS = [
  { label: 'Who + struggle', text: '[Role] at [kind of company] who want to [goal] but struggle with [problem]' },
  { label: 'Stage', text: '[Audience] at the [stage] stage, deciding [decision]' },
];

export const BELIEF_STARTERS = [
  { label: 'X over Y', text: '[X] matters more than [Y]' },
  { label: 'Most get it wrong', text: 'Most [people] get [topic] wrong: [why]' },
  { label: "You don't need", text: "You don't need [common thing] to [outcome]" },
  { label: 'The best…', text: 'The best [role]s [habit]' },
];
