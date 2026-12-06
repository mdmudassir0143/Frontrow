import { getSettings, nicheList, saveSettings } from '@/lib/settings';
import { ingestPosts, suggestComments, setPaused, postIdeas, customPost, prefetchHot, rewriteComment, rescoreAll, noteActivity, exportMemory } from '@/lib/engine';
import { recordEvent, addVoiceSamples, consolidate } from '@/lib/memory';
import { aiStatus, warmUp } from '@/lib/ai';
import { getTrends } from '@/lib/trends';
import { kvGet, kvSet } from '@/lib/db';
import { recordOutcome } from '@/lib/results';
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
      noteActivity();
      const results = await ingestPosts(msg.posts.slice(0, 50));
      prefetchHot(results).catch(() => {});
      return results;
    }
    case 'ai:warm': return { model: await warmIfIdle() };
    case 'theme:set': await saveSettings({ theme: msg.theme }); return { ok: true };
    case 'backup:now': return { file: await backupNow() };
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
    case 'event': noteActivity(); return recordEvent(msg.event, await getSettings());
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

/** Save your memory (no API keys) to Downloads/Frontrow backups/frontrow-YYYY-MM-DD.json. */
async function backupNow(): Promise<string> {
  const data = JSON.stringify(await exportMemory());
  // Service workers can't make blob URLs, so the file goes out as a base64 data URL.
  const bytes = new TextEncoder().encode(data);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const file = `Frontrow backups/frontrow-${new Date().toISOString().slice(0, 10)}.json`;
  await browser.downloads.download({ url: `data:application/json;base64,${btoa(bin)}`, filename: file, saveAs: false, conflictAction: 'overwrite' });
  await kvSet('lastBackup', Date.now());
  return file;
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
    if (UNPACKED) browser.alarms.create('build-check', { periodInMinutes: 0.5 });
    if (reason === 'install') await openDashboard('welcome');
    if (reason === 'update') await reinjectOpenTabs();
  });

  browser.runtime.onStartup.addListener(() => { dailyJobs(); });

  browser.alarms.onAlarm.addListener((a) => {
    if (a.name === 'daily') dailyJobs();
    if (a.name === 'build-check') checkForNewBuild();
  });
});
