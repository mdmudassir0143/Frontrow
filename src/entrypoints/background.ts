import { getSettings, nicheList } from '@/lib/settings';
import { ingestPosts, suggestComments, setPaused, postIdeas, customPost, prefetchHot } from '@/lib/engine';
import { recordEvent, addVoiceSamples, consolidate } from '@/lib/memory';
import { aiStatus, warmUp } from '@/lib/ai';
import { getTrends } from '@/lib/trends';
import { kvGet, kvSet } from '@/lib/db';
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
  try {
    const r = await fetch(browser.runtime.getURL('/build-id.txt' as any), { cache: 'no-store' });
    const id = (await r.text()).trim();
    if (id && id !== __FRONTROW_BUILD__) browser.runtime.reload();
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
      const results = await ingestPosts(msg.posts.slice(0, 50));
      prefetchHot(results).catch(() => {});
      return results;
    }
    case 'ai:warm': return { model: await warmIfIdle() };
    case 'event': return recordEvent(msg.event, await getSettings());
    case 'own:samples': return { added: (await getSettings()).paused ? 0 : await addVoiceSamples(msg.samples) };
    case 'suggest:comment': return suggestComments(msg.postId, { regenerate: msg.regenerate, post: msg.post });
    case 'post:focus': await kvSet('focusPost', { id: msg.postId, platform: msg.platform, t: Date.now() }); return { ok: true };
    case 'post:custom': return customPost(msg.req);
    case 'ideas:generate': return postIdeas({ regenerate: msg.regenerate });
    case 'settings:get': return getSettings();
    case 'ai:status': return aiStatus(await getSettings());
    case 'paused:set': await setPaused(msg.paused); return { ok: true };
    case 'dashboard:open': await openDashboard(msg.hash); return { ok: true };
  }
}

async function dailyJobs() {
  const s = await getSettings();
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
    port.onDisconnect.addListener(() => { open = false; });
    const post = (m: StreamMessage) => { if (open) port.postMessage(m); };
    port.onMessage.addListener(async (req: StreamRequest) => {
      const onPartial = (items: { angle: string; text: string }[]) => post({ type: 'partial', items });
      try {
        const data = req.kind === 'comment'
          ? await suggestComments(req.postId, { regenerate: req.regenerate, post: req.post, onPartial, mode: req.mode })
          : await customPost(req.req, onPartial);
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
