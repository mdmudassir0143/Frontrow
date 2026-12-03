import '@/content/panel.css';
import { mountFrontrow } from '@/content/mount';
import { x } from '@/content/x';

export default defineContentScript({
  matches: ['https://x.com/*', 'https://twitter.com/*'],
  cssInjectionMode: 'ui',
  runAt: 'document_idle',
  main: (ctx) => mountFrontrow(ctx, x),
});
