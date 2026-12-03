// Pure helpers (no database import) so content scripts stay small.
import type { Settings } from './types';

export function linkedinSlug(s: Pick<Settings, 'linkedinUrl'>): string {
  const m = s.linkedinUrl.match(/linkedin\.com\/in\/([^/?#]+)/i);
  return (m ? decodeURIComponent(m[1]) : s.linkedinUrl.trim()).toLowerCase();
}

export function xHandle(s: Pick<Settings, 'xHandle'>): string {
  return s.xHandle.replace(/^@/, '').trim().toLowerCase();
}
