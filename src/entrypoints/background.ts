import { getSettings, nicheList, saveSettings } from '@/lib/settings';
import { ingestPosts, suggestComments, setPaused, postIdeas, customPost, prefetchHot, rewriteComment, rescoreAll, noteActivity, exportMemory, idleFor, todayKey, importProfile, learnBrand } from '@/lib/engine';
import { recordEvent, addVoiceSamples, consolidate, refreshStyleCard } from '@/lib/memory';
import { aiStatus, warmUp, aiBusy } from '@/lib/ai';
import { getTrends } from '@/lib/trends';
import { db, kvGet, kvSet } from '@/lib/db';
import { recordOutcome } from '@/lib/results';
import { backupNow as runBackup } from '@/lib/backup';
import { bestTime, MIN_SAMPLES } from '@/lib/besttime';
import { reminderDue, reminderText } from '@/lib/reminders';
import { dayStart } from '@/lib/goals';
import { STREAM_PORT, type Request, type StreamMessage, type StreamRequest } from '@/lib/messages';

const DASHBOARD = '/dashboard.html';

async function openDashboard(hash = '') {
  const url = browser.runtime.getURL(DASHBOARD);
  const [tab] = await browser.tabs.query({ url: `${url}*` });
  if (tab?.id) {
    await browser.tabs.update(tab.id, { active: true, ...(hash ? { url: `${url}#${hash}` } : {}) });
    if (tab.windowId) await browser.windows.update(tab.windowId, { focused: true });
  } else {
    await browser.tabs.create({ url: `${url}${hash ? `#${hash}` : ''}` });
  }
}

// ----- self-update for unpacked installs: reload when a new build lands in dist/ -----
const UNPACKED = !('update_url' in browser.runtime.getManifest());
let lastBuildCheck = 0;
async function checkForNewBuild() {
  if (!UNPACKED || Date.now() - lastBuildCheck < 4000) return;
  lastBuildCheck = Date.now();
  const read = async (path: string) => {
    const r = await fetch(browser.runtime.getURL(path as any), { cache: 'no-store' });
    if (!r.ok) throw new Error(path);
    return r.text();
  };
  try {
    const id = (await read('/build-id.txt')).trim();
    if (!id || id === __FRONTROW_BUILD__) return;
    // A build writes many files. Reloading half-way makes Chrome disable the extension, so wait until
    // the build has settled: same id twice, a manifest that parses, and a non-empty background script.
    await new Promise((r) => setTimeout(r, 6000));
    if ((await read('/build-id.txt')).trim() !== id) return; // still building; next check will catch it
    JSON.parse(await read('/manifest.json'));
    if ((await read('/background.js')).length < 1000) return;
    browser.runtime.reload();
  } catch { /* mid-build; try again later */ }
}

/** After an update, put the new content script into LinkedIn / X tabs that are already open. */
async function reinjectOpenTabs() {
  const scripts = browser.runtime.getManifest().content_scripts ?? [];
  for (const cs of scripts) {
    const tabs = await browser.tabs.query({ url: cs.matches ?? [] });
    for (const tab of tabs) {
      if (!tab.id || tab.discarded) continue;
      await browser.scripting.executeScript({ target: { tabId: tab.id }, files: (cs.js ?? []) as any }).catch(() => {});
    }
  }
}

// Load the comment model once you open LinkedIn / X, and again only if it may have been unloaded.
let lastWarm = 0;
async function warmIfIdle() {
  if (Date.now() - lastWarm < 20 * 60_000) return null;
  lastWarm = Date.now();
  return warmUp(await getSettings(), 'fast').catch(() => { lastWarm = 0; return null; });
}

async function handle(msg: Request): Promise<unknown> {
  switch (msg.type) {
    case 'posts:seen': {
      rememberActivity();
      const results = await ingestPosts(msg.posts.slice(0, 50));
      prefetchHot(results).catch(() => {});
      return results;
    }
    case 'ai:warm': return { model: await warmIfIdle() };
    case 'theme:set': await saveSettings({ theme: msg.theme }); return { ok: true };
    case 'backup:now': return { file: await backupNow() };
    case 'profile:import': return importProfile(msg.profile);
    case 'brand:learn': return learnBrand();
    case 'profile:fetch': return fetchOwnProfile(msg.platform);
    case 'memory:relearn': {
      const r = await consolidate(await getSettings(), { force: true });
      await rescoreAll();
      return { voiceError: (r as any)?.voiceError };
    }
    case 'outcome:seen': return { updated: await recordOutcome(msg.postId, msg.threads.slice(0, 60)) };
    case 'health:report': {
      // Can Frontrow still read posts on this site? The popup warns when it can't.
      const h = await kvGet<Record<string, { ok: boolean; t: number; path: string }>>('health', {});
      h[msg.platform] = { ok: msg.ok, t: Date.now(), path: msg.path };
      await kvSet('health', h);
      return { ok: true };
    }
    case 'identity:detected': {
      // Fill your handle in only if you haven't set one, so your own posts aren't scored as others'.
      const cur = await getSettings();
      if (msg.platform === 'x' && /^[A-Za-z0-9_]{1,15}$/.test(msg.handle)) await kvSet('detectedXHandle', msg.handle);
      if (msg.platform !== 'x' || cur.xHandle || !/^[A-Za-z0-9_]{1,15}$/.test(msg.handle)) return { saved: false };
      await saveSettings({ xHandle: msg.handle });
      await rescoreAll();
      return { saved: true };
    }
    case 'event': rememberActivity(); return recordEvent(msg.event, await getSettings());
    case 'own:samples': return { added: (await getSettings()).paused ? 0 : await addVoiceSamples(msg.samples) };
    case 'suggest:comment': return suggestComments(msg.postId, { regenerate: msg.regenerate, post: msg.post });
    case 'post:focus': await kvSet('focusPost', { id: msg.postId, platform: msg.platform, t: Date.now() }); return { ok: true };
    case 'post:custom': return customPost(msg.req);
    case 'ideas:generate': return postIdeas({ regenerate: msg.regenerate, auto: msg.auto });
    case 'settings:get': return getSettings();
    case 'ai:status': return aiStatus(await getSettings());
    case 'paused:set': await setPaused(msg.paused); return { ok: true };
    case 'dashboard:open': await openDashboard(msg.hash); return { ok: true };
  }
}

/**
 * "Fetch from my profile" on the Brand page: open your own profile in a background tab, wait until
 * the page shows it (name, headline, about, recent posts), import it, and close the tab again.
 */
async function fetchOwnProfile(platform: 'linkedin' | 'x') {
  const s = await getSettings();
  let url: string;
  if (platform === 'linkedin') {
    // /in/me/ redirects to whoever is signed in.
    url = /linkedin\.com\/in\//i.test(s.linkedinUrl) ? s.linkedinUrl : 'https://www.linkedin.com/in/me/';
  } else {
    const handle = s.xHandle.replace(/^@/, '').trim() || (await kvGet<string>('detectedXHandle', ''));
    if (!handle) throw Object.assign(new Error('Frontrow doesn\'t know your X handle yet.'), { help: 'Add it in Settings, or open x.com once while signed in, then try again.' });
    url = `https://x.com/${handle}`;
  }
  const tab = await browser.tabs.create({ url, active: false });
  try {
    type Profile = import('@/lib/types').OwnProfile;
    let profile: Profile | null = null;
    let lastPath = '';
    const started = Date.now();
    // Up to 40 s: wait for the profile, then a few more seconds for its posts to load.
    while (Date.now() - started < 40_000) {
      await new Promise((r) => setTimeout(r, 1500));
      const r = await browser.tabs.sendMessage(tab.id!, { type: 'profile:read' }).catch(() => null) as { profile: Profile | null; path: string } | null;
      if (!r) continue; // still loading, or the content script isn't in yet
      lastPath = r.path;
      if (r.profile) {
        profile = r.profile;
        if (r.profile.posts.length >= 3 || Date.now() - started > 15_000) break;
      }
    }
    if (!profile) {
      const signedOut = /login|signin|authwall|i\/flow/i.test(lastPath);
      throw Object.assign(new Error(signedOut ? `You're not signed in to ${platform === 'x' ? 'X' : 'LinkedIn'} in this browser.` : 'Couldn\'t read your profile page.'),
        { help: signedOut ? 'Sign in, then try again.' : 'Open your profile yourself and click "Set up Frontrow from my profile".' });
    }
    if (platform === 'linkedin' && !/linkedin\.com\/in\//i.test(s.linkedinUrl)) await saveSettings({ linkedinUrl: profile.url });
    const r = await importProfile(profile);
    return { ...r, name: profile.name, posts: profile.posts.length };
  } finally {
    await browser.tabs.remove(tab.id!).catch(() => {});
  }
}

/** Save your memory (no API keys) to Downloads/Frontrow backups/frontrow-YYYY-MM-DD.json. */
const backupNow = () => runBackup((o) => browser.downloads.download(o));

// Today's ideas use the big model (minutes on a 16 GB Mac), so they're written while you're away:
// no LinkedIn/X activity for 8 minutes, nothing else using the model, and only once a day.
let ideasRunning = false;
// The worker restarts often; keep "last active" in session storage so a restart doesn't look like idleness.
let savedAt = 0;
function rememberActivity() {
  noteActivity();
  if (Date.now() - savedAt > 30_000) { savedAt = Date.now(); browser.storage.session.set({ lastActivity: savedAt }).catch(() => {}); }
}
async function idleMs() {
  const { lastActivity = 0 } = await browser.storage.session.get('lastActivity').catch(() => ({} as any));
  return Math.min(idleFor(), Date.now() - (lastActivity || 0));
}
// Best-time reminders: checked every 5 minutes; at most one per network per day.
async function maybeRemind() {
  const s = await getSettings();
  if (!s.reminders || s.paused || !s.onboarded) return;
  const sent = await kvGet<Record<string, string>>('reminderSent', {});
  const today = new Date();
  const ideas = (await db.suggestions.get(`ideas:${todayKey()}`))?.ideas ?? [];
  for (const platform of ['linkedin', 'x'] as const) {
    const posts = await db.posts.where('platform').equals(platform).toArray();
    const bt = bestTime(posts, platform);
    if (bt.samples < MIN_SAMPLES || !bt.best.length) continue; // not enough data yet
    const postedToday = (await db.voice.where('t').above(dayStart(Date.now())).toArray()).some((v) => v.kind === 'post' && v.posted && v.platform === platform);
    const cell = reminderDue(bt.best, today, { lastSentDay: sent[platform], postedToday });
    if (!cell) continue;
    const { title, message } = reminderText(platform, cell, ideas.find((i) => i.platform === platform)?.hook);
    await browser.notifications.create(`frontrow-remind-${platform}`, { type: 'basic', iconUrl: browser.runtime.getURL('/icon/128.png' as any), title, message, priority: 0 });
    sent[platform] = today.toDateString();
    await kvSet('reminderSent', sent);
  }
}

async function maybeWriteIdeas() {
  if (ideasRunning || aiBusy()) return;
  const idle = await idleMs();
  // The style card is quick (small model, a few seconds): refresh it after 2 idle minutes if needed.
  if (idle >= 2 * 60_000) await refreshStyleCard(await getSettings()).catch(() => {});
  if (aiBusy() || idle < 8 * 60_000 || new Date().getHours() < 6) return;
  const s = await getSettings();
  if (s.paused || !s.onboarded) return;
  if ((await db.suggestions.get(`ideas:${todayKey()}`))?.ideas?.length) {
    await maybeLearnBrand();
    return;
  }
  ideasRunning = true;
  try { await postIdeas({ auto: true }); } catch { /* you needed the model, or it failed: try again later */ } finally { ideasRunning = false; }
}

/** Re-read your brand from your activity while you're away: when something new happened, at most every 3 days. */
async function maybeLearnBrand() {
  if (!(await kvGet('brandDirty', false))) return;
  const last = (await kvGet<{ t: number } | null>('brandLearned', null))?.t ?? 0;
  if (Date.now() - last < 3 * 86_400_000) return;
  ideasRunning = true;
  try { await learnBrand({ background: true }); } catch { /* not enough data or model busy: later */ } finally { ideasRunning = false; }
}

async function dailyJobs() {
  const s = await getSettings();
  if (s.weeklyBackup && Date.now() - (await kvGet<number>('lastBackup', 0)) > 7 * 86_400_000) await backupNow().catch(() => {});
  const last = await kvGet<number>('lastConsolidation', 0);
  if (Date.now() - last > 20 * 3_600_000) await consolidate(s).catch(() => {});
  const interest = await kvGet<Record<string, number>>('interest', {});
  await getTrends(s, { interest, niche: nicheList(s) }).catch(() => {});
}

export default defineBackground(() => {
  browser.runtime.onMessage.addListener((msg: Request, _sender, sendResponse) => {
    setTimeout(checkForNewBuild, 1500);
    handle(msg)
      .then((data) => sendResponse({ ok: true, data }))
      .catch((e: any) => sendResponse({ ok: false, error: e?.message || String(e), help: e?.help, code: e?.code }));
    return true; // async response
  });

  // Clicking a reminder opens today's ideas.
  browser.notifications.onClicked.addListener((id) => {
    if (id.startsWith('frontrow-remind-')) { openDashboard('today'); browser.notifications.clear(id); }
  });

  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== STREAM_PORT) return;
    let open = true;
    // The page closed the panel, moved to another post or went away: stop the work.
    const cancel = new AbortController();
    port.onDisconnect.addListener(() => { open = false; cancel.abort(); });
    const post = (m: StreamMessage) => { if (open) port.postMessage(m); };
    port.onMessage.addListener(async (req: StreamRequest) => {
      const onPartial = (items: { angle: string; text: string }[]) => post({ type: 'partial', items });
      try {
        const data = req.kind === 'comment'
          ? await suggestComments(req.postId, { regenerate: req.regenerate, post: req.post, onPartial, mode: req.mode, signal: cancel.signal })
          : req.kind === 'rewrite'
            ? await rewriteComment(req.req, onPartial, cancel.signal)
            : await customPost(req.req, onPartial, cancel.signal);
        post({ type: 'done', data });
      } catch (e: any) {
        post({ type: 'error', error: e?.message || String(e), help: e?.help, code: e?.code });
      }
    });
  });

  browser.runtime.onInstalled.addListener(async ({ reason }) => {
    browser.alarms.create('daily', { periodInMinutes: 60 });
    browser.alarms.create('ideas', { periodInMinutes: 5 });
    if (UNPACKED) browser.alarms.create('build-check', { periodInMinutes: 0.5 });
    if (reason === 'install') await openDashboard('welcome');
    if (reason === 'update') await reinjectOpenTabs();
  });

  browser.runtime.onStartup.addListener(() => {
    browser.alarms.create('ideas', { periodInMinutes: 5 });
    dailyJobs();
  });

  browser.alarms.onAlarm.addListener((a) => {
    if (a.name === 'daily') dailyJobs();
    if (a.name === 'ideas') { maybeRemind().catch(() => {}); maybeWriteIdeas(); }
    if (a.name === 'build-check') checkForNewBuild();
  });
});
