import ReactDOM from 'react-dom/client';
import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import { createShadowRootUi } from 'wxt/utils/content-script-ui/shadow-root';
import type { Adapter } from './adapter';
import { startScanner } from './scanner';
import { Panel } from './Panel';
import { getState, setState, subscribe } from './store';
import { frontrowIsDark } from './theme';
import { send } from '@/lib/messages';

/** Fonts must be declared in the page document (shadow roots can't load @font-face). */
function injectFonts() {
  if (document.getElementById('frontrow-fonts')) return;
  const url = (p: string) => browser.runtime.getURL(p as any);
  const style = document.createElement('style');
  style.id = 'frontrow-fonts';
  style.textContent = `
    @font-face{font-family:'Frontrow Plex Sans';src:url(${url('/fonts/plex-sans.woff2')}) format('woff2');font-weight:100 700;font-display:swap}
    @font-face{font-family:'Frontrow Plex Mono';src:url(${url('/fonts/plex-mono.woff2')}) format('woff2');font-weight:400;font-display:swap}
    @font-face{font-family:'Frontrow Plex Mono';src:url(${url('/fonts/plex-mono-500.woff2')}) format('woff2');font-weight:500 600;font-display:swap}`;
  document.head.appendChild(style);
}

/** Shared entry for both sites: start the passive scanner and mount the panel UI. */
export async function mountFrontrow(ctx: ContentScriptContext, adapter: Adapter) {
  let settings;
  try {
    settings = await send({ type: 'settings:get' });
  } catch {
    return; // background not ready (e.g. extension just reloaded)
  }
  // A previous copy of this script (from before an update) may still be in the page.
  document.querySelectorAll('frontrow-ui, [data-frontrow-badge]').forEach((n) => n.remove());
  document.querySelectorAll('[data-frontrow]').forEach((n) => n.removeAttribute('data-frontrow'));
  document.documentElement.setAttribute('data-frontrow-build', __FRONTROW_BUILD__);
  injectFonts();
  setState({ paused: settings.paused, onboarded: settings.onboarded, theme: settings.theme ?? 'auto' });
  send({ type: 'ai:warm' }).catch(() => {}); // load the model now, not on your first draft
  // Learn your own handle from the site (only if Settings has none) so your posts aren't scored.
  setTimeout(() => {
    const h = adapter.ownHandle?.();
    if (h && !settings.xHandle) send({ type: 'identity:detected', platform: adapter.platform, handle: h }).catch(() => {});
  }, 4000);
  const scanner = startScanner(adapter, settings);

  const ui = await createShadowRootUi(ctx, {
    name: 'frontrow-ui',
    position: 'overlay',
    zIndex: 2147483000,
    anchor: 'body',
    append: 'last',
    onMount(container) {
      const root = ReactDOM.createRoot(container);
      root.render(<Panel learnFromPage={scanner.learnFromPage} />);
      return root;
    },
    onRemove(root) {
      root?.unmount();
    },
  });
  ui.mount();
  const syncTheme = () => ui.shadowHost.setAttribute('data-theme', frontrowIsDark(getState().theme) ? 'dark' : 'light');
  syncTheme();
  // React to the site switching theme instead of checking every few seconds.
  const themeWatch = new MutationObserver(syncTheme);
  for (const el of [document.documentElement, document.body]) {
    themeWatch.observe(el, { attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'data-color-scheme'] });
  }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncTheme);
  subscribe(syncTheme); // instant when you flip it in the panel

  // Keep paused/onboarded state in sync when settings change in the dashboard.
  setInterval(async () => {
    if (document.hidden) return;
    try {
      const s = await send({ type: 'settings:get' });
      setState({ paused: s.paused, onboarded: s.onboarded, theme: s.theme ?? 'auto' });
      scanner.updateSettings(s);
    } catch { /* ignore */ }
  }, 15_000);
}
