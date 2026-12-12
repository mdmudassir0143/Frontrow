export type Platform = 'linkedin' | 'x';

export interface Metrics {
  likes: number;
  comments: number;
  reposts: number;
}

/** A post as extracted from the page by a content script. */
export interface ScrapedPost {
  id: string;
  platform: Platform;
  url: string;
  author: string;
  authorHandle: string;
  authorHeadline: string;
  text: string;
  postedAt: number | null;
  metrics: Metrics;
  /** Top comments visible on the post when it was opened (other people's, not yours). */
  comments?: PostComment[];
}

export interface PostComment { author: string; text: string; likes: number }

/** What your own profile page shows (read only when you open it). */
export interface OwnProfile { platform: Platform; url: string; handle?: string; name: string; headline: string; about: string; posts: string[] }

/** Settings Frontrow suggests from your profile; empty fields are filled, the rest you can apply in Settings. */
export interface ProfileSuggestion { platform: Platform; t: number; name?: string; niche?: string; audience?: string; goals?: string; tone?: string; linkedinUrl?: string; xHandle?: string }

/** A comment by someone else that got likes: a reference for how real people write here. */
export interface HumanComment { id: string; platform: Platform; text: string; likes: number; topics: string[]; t: number }

export interface StoredPost extends ScrapedPost {
  firstSeen: number;
  lastSeen: number;
  metricsHistory: (Metrics & { t: number })[];
  topics: string[];
  mine: boolean;
  score: number;
  reasons: string[];
  commented?: boolean;
  dismissed?: boolean;
}

export type EventType =
  | 'dwell' | 'skip' | 'expand' | 'like' | 'save' | 'repost' | 'comment'
  | 'copy' | 'open' | 'regenerate' | 'dismiss'
  | 'thumbs_up' | 'thumbs_down' | 'rewrite' | 'insert';

export interface MemoryEvent {
  id?: number;
  t: number;
  type: EventType;
  platform?: Platform;
  postId?: string;
  author?: string;
  topics?: string[];
  seconds?: number;
  text?: string;
  url?: string;
  /** Draft angle (Supportive, Short...) or rewrite action (Shorter, Warmer...). */
  angle?: string;
}

/** What you told Frontrow about its drafts: 👍/👎 and which rewrite buttons you use. */
export interface DraftFeedback {
  liked: { angle: string; text: string; t: number }[];
  disliked: { angle: string; text: string; t: number }[];
  rewrites: Record<string, number>;
}

export interface VoiceSample {
  id: string;
  platform: Platform;
  kind: 'post' | 'comment';
  text: string;
  t: number;
  source: string;
  topics: string[];
  embedding?: number[];
  /** True only when this is a post you published at time `t` (seen in the feed with its date, or "I posted this").
   *  Imported or pasted samples are for your voice only and don't count towards weekly goals. */
  posted?: boolean;
}

export interface EditPair {
  id?: number;
  t: number;
  platform?: Platform;
  draft: string;
  final: string;
  similarity: number;
}

export interface Draft {
  angle: string;
  text: string;
}

export interface PostIdea {
  platform: Platform;
  format: string;
  topic: string;
  hook: string;
  body: string;
  whyNow: string;
  /** The content pillar this idea builds (from your brand). */
  pillar?: string;
}

export interface SuggestionRow {
  key: string;            // `comment:<postId>` or `ideas:<yyyy-mm-dd>`
  createdAt: number;
  model: string;
  drafts?: Draft[];
  ideas?: PostIdea[];
  /** How many of the post's comments the drafts were written with. */
  usedComments?: number;
  /** Prompt version the drafts were written with. */
  v?: number;
  /** All angles written (quick pair + "more"). */
  complete?: boolean;
  /** Joke / sarcasm / serious, as decided when drafting. */
  tone?: 'joke' | 'sarcasm' | 'serious';
}

export interface TrendItem {
  title: string;
  url: string;
  source: string;
  meta: string;
  relevance?: number;
}

export interface VoiceProfile {
  profile: string;
  rules: string[];       // learned by the model
  userRules: string[];   // written by the user
  autoRules: string[];   // heuristics from edits
  updatedAt?: number;
}

export interface Settings {
  onboarded: boolean;
  name: string;
  linkedinUrl: string;
  xHandle: string;
  niche: string;
  audience: string;
  goals: string;
  tone: string;
  languages: string;
  avoid: string;
  provider: 'ollama' | 'gemini';
  ollamaUrl: string;
  preferredModel: string;
  chatModel: string;
  embedModel: string;
  geminiKey: string;
  geminiModel: string;
  trendsRegion: string;
  subreddits: string;
  rssFeeds: string;
  hotThreshold: number;
  /** `people`: the author is someone you want to build a relationship with (from your brand). */
  weights: { topic: number; recency: number; velocity: number; crowd: number; author: number; people: number };
  paused: boolean;
  retentionDays: number;
  /** Old on/off switch, kept so earlier settings still load. Use suggestMode. */
  autoSuggest: boolean;
  /**
   * When you engage with a post (expand it, click Comment, type a reply):
   * 'quiet' = write replies in the background and show "replies ready" on the post and by the comment box;
   * 'panel' = open the drafts panel; 'off' = only when you click a badge.
   */
  suggestMode: 'quiet' | 'panel' | 'off';
  /** '' = auto (a fast model for comments), 'same' = the writing model, or a model name. */
  commentModel: string;
  /** Old draft-ahead switch (was on by default). Replaced by draftAhead. */
  prefetch: boolean;
  /** Write drafts for the very best posts while you're idle (off by default: it competes for the GPU). */
  draftAhead: boolean;
  /** How long the model stays in memory after use. 5 min frees ~6 GB sooner; 30 min means fewer reloads. */
  keepModelLoaded: '5m' | '30m';
  /** 'auto' follows your Mac (and, on LinkedIn/X, the site's own theme). */
  theme: 'auto' | 'light' | 'dark';
  /** Polish checks factual claims in your own reply against Wikipedia and Hacker News. */
  factCheck: boolean;
  /** Save a copy of your memory to Downloads/Frontrow backups once a week. */
  weeklyBackup: boolean;
  /** Comments to post per day, and posts per week (goal + streak). */
  dailyCommentGoal: number;
  weeklyPostGoal: number;
  /** The same goals for X (the two above are LinkedIn's). */
  xDailyCommentGoal: number;
  xWeeklyPostGoal: number;
  /** A notification during your best posting window, at most once a day per network. */
  reminders: boolean;
}
