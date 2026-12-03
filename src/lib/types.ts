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
  | 'copy' | 'open' | 'regenerate' | 'dismiss';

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
  weights: { topic: number; recency: number; velocity: number; crowd: number; author: number };
  paused: boolean;
  retentionDays: number;
  /** Open comment suggestions when you expand a post, click Comment, or open a single post. */
  autoSuggest: boolean;
  /** '' = auto (a fast model for comments), 'same' = the writing model, or a model name. */
  commentModel: string;
  /** Write drafts in the background for high-scoring posts while you scroll. */
  prefetch: boolean;
}
