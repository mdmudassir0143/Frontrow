// Free trend sources. Fetched at most every few hours; cached for offline use.

import { kvGet, kvSet } from './db';
import { tokenize } from './text';
import type { Settings, TrendItem } from './types';

interface TrendsCache { t: number; items: TrendItem[]; errors: string[] }

const SIX_HOURS = 6 * 3600_000;

async function getText(url: string, timeout = 10_000): Promise<string> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(t);
  }
}

function decode(s = ''): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .trim();
}

/** Minimal RSS/Atom parser (service workers have no DOMParser). */
export function parseFeed(xml: string, source: string): TrendItem[] {
  const items: TrendItem[] = [];
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  for (const b of blocks.slice(0, 25)) {
    const title = decode((b.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]);
    let link = decode((b.match(/<link[^>]*>([\s\S]*?)<\/link>/i) || [])[1]);
    if (!link) link = (b.match(/<link[^>]*href="([^"]+)"/i) || [])[1] || '';
    const traffic = decode((b.match(/<ht:approx_traffic>([\s\S]*?)<\/ht:approx_traffic>/i) || [])[1]);
    if (title) items.push({ title, url: link, source, meta: traffic ? `${traffic} searches` : '' });
  }
  return items;
}

async function hackerNews(): Promise<TrendItem[]> {
  const ids = JSON.parse(await getText('https://hacker-news.firebaseio.com/v0/topstories.json')).slice(0, 30);
  const items = await Promise.all(ids.map((id: number) =>
    getText(`https://hacker-news.firebaseio.com/v0/item/${id}.json`).then(JSON.parse).catch(() => null)));
  return items.filter(Boolean).map((i: any) => ({
    title: i.title, url: i.url || `https://news.ycombinator.com/item?id=${i.id}`,
    source: 'Hacker News', meta: `${i.score} points`,
  }));
}

async function googleTrends(region: string) {
  const xml = await getText(`https://trends.google.com/trending/rss?geo=${encodeURIComponent(region || 'US')}`);
  return parseFeed(xml, `Google Trends ${region}`);
}

async function reddit(sub: string): Promise<TrendItem[]> {
  const json = JSON.parse(await getText(`https://www.reddit.com/r/${encodeURIComponent(sub)}/top.json?t=day&limit=15`));
  return (json.data?.children || []).map((c: any) => ({
    title: c.data.title, url: `https://www.reddit.com${c.data.permalink}`,
    source: `r/${sub}`, meta: `${c.data.ups} upvotes`,
  }));
}

function list(s: string) {
  return (s || '').split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
}

/** Rank trend items by overlap with the user's interests. */
export function rankTrends(items: TrendItem[], interest: Record<string, number>, niche: string[]): TrendItem[] {
  const nicheTokens = niche.flatMap((n) => tokenize(n));
  return items
    .map((it) => {
      const toks = tokenize(it.title);
      let rel = 0;
      for (const t of toks) {
        rel += Math.max(0, interest[t] || 0) * 0.3;
        if (nicheTokens.some((n) => n === t || (n.length > 4 && t.startsWith(n.slice(0, -1))))) rel += 4;
      }
      return { ...it, relevance: Math.round(Math.tanh(rel / 6) * 100) };
    })
    .sort((a, b) => b.relevance - a.relevance);
}

export async function getTrends(
  settings: Settings,
  { force = false, interest = {}, niche = [] }: { force?: boolean; interest?: Record<string, number>; niche?: string[] } = {},
) {
  const cache = await kvGet<TrendsCache>('trendsCache', { t: 0, items: [], errors: [] });
  if (!force && Date.now() - cache.t < SIX_HOURS && cache.items.length) {
    return { ...cache, items: rankTrends(cache.items, interest, niche), cached: true };
  }
  const jobs: [string, Promise<TrendItem[]>][] = [
    ['Hacker News', hackerNews()],
    ['Google Trends', googleTrends(settings.trendsRegion)],
    ...list(settings.subreddits).map((s): [string, Promise<TrendItem[]>] => [`r/${s}`, reddit(s.replace(/^r\//, ''))]),
    ...list(settings.rssFeeds).map((u): [string, Promise<TrendItem[]>] => [u, getText(u).then((x) => parseFeed(x, new URL(u).hostname))]),
  ];
  const results = await Promise.allSettled(jobs.map(([, p]) => p));
  const items: TrendItem[] = [], errors: string[] = [];
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') items.push(...r.value);
    else errors.push(`${jobs[i][0]}: ${(r.reason as Error)?.message || 'failed'}`);
  });
  if (!items.length) {
    // Offline: keep serving the old cache.
    return { ...cache, items: rankTrends(cache.items, interest, niche), errors, cached: true, offline: true };
  }
  const fresh: TrendsCache = { t: Date.now(), items, errors };
  await kvSet('trendsCache', fresh);
  return { ...fresh, items: rankTrends(items, interest, niche), cached: false };
}
