import { kvGet, kvSet } from './db';
import type { Settings } from './types';

/** Google retires Gemini models for new users; keep this on a current one. */
export const GEMINI_DEFAULT_MODEL = 'gemini-3.5-flash-lite';
/** Models Google no longer serves to new keys. Saved settings using one are moved to the default. */
const RETIRED_GEMINI = /^gemini-(1\.0|1\.5|2\.0|2\.5)-/;

export const DEFAULT_SETTINGS: Settings = {
  onboarded: false,
  name: '',
  linkedinUrl: '',
  xHandle: '',
  niche: '',
  audience: '',
  goals: '',
  tone: 'Warm, direct, practical',
  languages: 'English',
  avoid: '',
  provider: 'ollama',
  ollamaUrl: 'http://localhost:11434',
  preferredModel: 'qwen3.5:9b',
  chatModel: '',
  embedModel: '',
  geminiKey: '',
  geminiModel: GEMINI_DEFAULT_MODEL,
  trendsRegion: 'US',
  subreddits: '',
  rssFeeds: '',
  hotThreshold: 60,
  weights: { topic: 0.35, recency: 0.2, velocity: 0.2, crowd: 0.1, author: 0.15, people: 0.2 },
  paused: false,
  retentionDays: 90,
  autoSuggest: true,
  suggestMode: 'quiet',
  commentModel: 'fast',
  prefetch: true,
  draftAhead: false,
  keepModelLoaded: '5m',
  theme: 'auto',
  factCheck: true,
  weeklyBackup: true,
  dailyCommentGoal: 5,
  weeklyPostGoal: 2,
  xDailyCommentGoal: 5,
  xWeeklyPostGoal: 3,
  reminders: true,
};

export async function getSettings(): Promise<Settings> {
  const saved = await kvGet<Partial<Settings>>('settings', {});
  const s = { ...DEFAULT_SETTINGS, ...saved, weights: { ...DEFAULT_SETTINGS.weights, ...(saved.weights || {}) } };
  if (!saved.suggestMode && saved.autoSuggest === false) s.suggestMode = 'off'; // carry over the old switch
  s.geminiModel = s.geminiModel.trim().replace(/^models\//, '');
  if (!s.geminiModel || RETIRED_GEMINI.test(s.geminiModel)) s.geminiModel = GEMINI_DEFAULT_MODEL;
  return s;
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const cur = await getSettings();
  const next = { ...cur, ...patch, weights: { ...cur.weights, ...(patch.weights || {}) } };
  await kvSet('settings', next);
  return next;
}

export function nicheList(s: Settings): string[] {
  return s.niche.split(/[,\n]/).map((x) => x.trim().toLowerCase()).filter(Boolean);
}

export { linkedinSlug, xHandle } from './identity';
