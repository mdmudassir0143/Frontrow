import ReactDOM from 'react-dom/client';
import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import { createShadowRootUi } from 'wxt/utils/content-script-ui/shadow-root';
import type { Adapter } from './adapter';
import { startScanner } from './scanner';
import { Panel } from './Panel';
import { setState } from './store';
import { pageIsDark } from './theme';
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
  setState({ paused: settings.paused, onboarded: settings.onboarded });
  send({ type: 'ai:warm' }).catch(() => {}); // load the model now, not on your first draft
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
  const syncTheme = () => ui.shadowHost.setAttribute('data-theme', pageIsDark() ? 'dark' : 'light');
  syncTheme();
  setInterval(syncTheme, 3000);

  // Keep paused/onboarded state in sync when settings change in the dashboard.
  setInterval(async () => {
    try {
      const s = await send({ type: 'settings:get' });
      setState({ paused: s.paused, onboarded: s.onboarded });
      scanner.updateSettings(s);
    } catch { /* ignore */ }
  }, 15_000);
}
