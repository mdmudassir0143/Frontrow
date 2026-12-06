import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';
import type { Plugin } from 'vite';

/**
 * Chrome refuses to load extension scripts containing Unicode "noncharacters"
 * (e.g. U+FFFF, which the minifier inlines from Dexie). Escape all non-ASCII
 * as \uXXXX so every emitted file is plain ASCII.
 */
function asciiOnly(): Plugin {
  const escape = (code: string) =>
    code.replace(/[^\x00-\x7f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  return {
    name: 'ascii-only',
    enforce: 'post',
    generateBundle(_opts, bundle) {
      for (const f of Object.values(bundle)) {
        if (f.type === 'chunk') f.code = escape(f.code);
      }
    },
  };
}

/** Changes every build. An unpacked install compares it with build-id.txt on disk and reloads itself. */
const BUILD_ID = Date.now().toString(36);
function buildId(): Plugin {
  return {
    name: 'frontrow-build-id',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'build-id.txt', source: BUILD_ID });
    },
  };
}

export default defineConfig({
  srcDir: 'src',
  outDir: 'dist',
  modules: ['@wxt-dev/module-react'],
  vite: () => ({ plugins: [tailwindcss(), asciiOnly(), buildId()], define: { __FRONTROW_BUILD__: JSON.stringify(BUILD_ID) } }),
  manifest: {
    name: 'Frontrow',
    description: 'Private, local suggestions for what to post and where to comment on LinkedIn and X. Never posts for you.',
    permissions: ['storage', 'alarms', 'declarativeNetRequest', 'unlimitedStorage', 'clipboardWrite', 'scripting', 'downloads', 'notifications'],
    host_permissions: [
      'https://www.linkedin.com/*',
      'https://x.com/*',
      'https://twitter.com/*',
      'http://localhost:11434/*',
      'http://127.0.0.1:11434/*',
      'https://hacker-news.firebaseio.com/*',
      'https://trends.google.com/*',
      'https://www.reddit.com/*',
      'https://generativelanguage.googleapis.com/*',
      // Fact-checking your own replies (Polish): search keywords only.
      'https://en.wikipedia.org/*',
      'https://hn.algolia.com/*',
    ],
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    action: { default_title: 'Frontrow' },
    web_accessible_resources: [
      { resources: ['fonts/*'], matches: ['https://www.linkedin.com/*', 'https://x.com/*', 'https://twitter.com/*'] },
    ],
    declarative_net_request: {
      rule_resources: [{ id: 'ollama_origin', enabled: true, path: 'rules/ollama.json' }],
    },
  },
});
