import type { AIStatus } from '@/lib/ai';
import { Callout, Code } from './ui';

/** Explains, in plain words, what to do when the local AI isn't ready. */
export function AIBanner({ status, compact }: { status: AIStatus | null; compact?: boolean }) {
  if (!status) return null;
  if (!status.ok) {
    return (
      <Callout tone="error" title={status.error || 'The AI is not available.'}>
        {status.help ? <>Fix: <Code>{status.help}</Code></> : 'Check Settings → AI.'}
        {!compact && <div className="mt-2">Everything else (memory, scoring, trends) keeps working without it.</div>}
      </Callout>
    );
  }
  if (status.provider === 'ollama' && status.preferredInstalled === false && !compact) {
    return (
      <Callout tone="warn" title={`Using ${status.chatModel} for now`}>
        Drafts will improve a lot with the recommended model. When you have Wi-Fi, run{' '}
        <Code>ollama pull {status.preferredModel}</Code> (about 6.6 GB) — Frontrow switches to it automatically.
      </Callout>
    );
  }
  return null;
}
