// Shared by the in-feed panel, the popup and the dashboard: rewrite buttons, undo and 👍/👎 for one draft.
import { useEffect, useRef, useState } from 'react';
import { send, stream } from '@/lib/messages';
import type { RewriteAction } from '@/lib/prompts';
import type { Platform, ScrapedPost } from '@/lib/types';

export function useDraftTool({ text, setText, angle, postId, platform, post }: {
  text: string; setText: (t: string) => void; angle: string;
  postId?: string; platform?: Platform; post?: ScrapedPost;
}) {
  const [busy, setBusy] = useState<RewriteAction | null>(null);
  const [prev, setPrev] = useState<string | null>(null);
  const [vote, setVote] = useState<'up' | 'down' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cancel = useRef<AbortController | null>(null);
  useEffect(() => () => cancel.current?.abort(), []); // the card went away: stop its rewrite

  async function rewrite(action: RewriteAction) {
    if (busy) return;
    const before = text;
    setBusy(action);
    setError(null);
    cancel.current = new AbortController();
    try {
      const r = await stream({ kind: 'rewrite', req: { text: before, action, postId, post, platform } }, (p) => { if (p[0]?.text) setText(p[0].text); }, cancel.current.signal);
      setText(r.text);
      setPrev(before);
    } catch (e: any) {
      setText(before);
      if (e?.code !== 'cancelled') setError(e.message);
    }
    setBusy(null);
  }

  function undo() {
    if (prev == null) return;
    setText(prev);
    setPrev(null);
  }

  function rate(v: 'up' | 'down') {
    const next = vote === v ? null : v;
    setVote(next);
    if (next) send({ type: 'event', event: { type: next === 'up' ? 'thumbs_up' : 'thumbs_down', postId, platform, angle, text } }).catch(() => {});
  }

  return { busy, prev, vote, error, rewrite, undo, rate };
}
