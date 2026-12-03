import '@/content/panel.css';
import { mountFrontrow } from '@/content/mount';
import { linkedin } from '@/content/linkedin';

export default defineContentScript({
  matches: ['https://www.linkedin.com/*'],
  cssInjectionMode: 'ui',
  runAt: 'document_idle',
  main: (ctx) => mountFrontrow(ctx, linkedin),
});
