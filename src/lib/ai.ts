// AI provider layer. Default: Ollama on this Mac. Optional: Gemini free tier.
import type { Settings } from './types';

export type AIErrorCode = 'offline' | 'no_model' | 'bad_key' | 'failed';

export class AIError extends Error {
  constructor(public code: AIErrorCode, message: string, public help?: string) {
    super(message);
  }
}

/** Best first; the first installed one is used when no model is pinned in Settings. */
const CHAT_PREFERENCE = ['qwen3.5:9b', 'qwen3:8b', 'qwen3.5', 'qwen3', 'llama3.1:8b', 'gemma3', 'mistral', 'llama3.2:latest', 'llama3.2'];
const THINKING = /(qwen3|deepseek-r1|gpt-oss|magistral|ornith)/i;
/** Small, quick models that still write decent comments. Used for comment drafts in "Auto". */
const FAST_PREFERENCE = ['llama3.2:latest', 'llama3.2:3b', 'qwen3:4b', 'gemma3:4b', 'phi4-mini', 'llama3.2'];
/** How long Ollama keeps a model in memory after a request, so the next draft starts instantly. */
/** Prompts are under ~1.5k tokens; a smaller window means a smaller memory footprint. One size for every
 * request, because a different num_ctx makes Ollama reload the model. */
const NUM_CTX = 4096;
const keepAlive = (s: Pick<Settings, 'keepModelLoaded'>) => (s.keepModelLoaded === '30m' ? '30m' : '5m');

export type Purpose = 'fast' | 'quality';

interface OllamaModel { name: string; size: number }

async function fetchJSON(url: string, opts: RequestInit = {}, timeoutMs = 120_000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...opts, signal: ctrl.signal });
    const text = await res.text();
    let body: any;
    try { body = JSON.parse(text); } catch { body = { raw: text }; }
    return { ok: res.ok, status: res.status, body };
  } finally {
    clearTimeout(timer);
  }
}

export async function ollamaModels(s: Settings): Promise<OllamaModel[]> {
  let r;
  try {
    r = await fetchJSON(`${s.ollamaUrl}/api/tags`, {}, 4000);
  } catch {
    throw new AIError('offline', 'Ollama is not running.', 'Open the Ollama app (or run `ollama serve`) and try again.');
  }
  if (r.status === 403) {
    throw new AIError('offline', 'Ollama refused the connection from Chrome.',
      'Run `launchctl setenv OLLAMA_ORIGINS "chrome-extension://*"`, then quit and reopen Ollama.');
  }
  if (!r.ok) throw new AIError('offline', `Ollama returned ${r.status}.`);
  return (r.body.models || []).map((m: any) => ({ name: m.name, size: m.size }));
}

export function pickChatModel(models: OllamaModel[], s: Pick<Settings, 'chatModel' | 'preferredModel'>): string | null {
  const chat = models.filter((m) => !/embed/i.test(m.name));
  const names = chat.map((m) => m.name);
  if (s.chatModel && names.includes(s.chatModel)) return s.chatModel;
  for (const p of [s.preferredModel, ...CHAT_PREFERENCE].filter(Boolean)) {
    const hit = names.find((n) => n === p || (!p.includes(':') && n.startsWith(`${p}:`)));
    if (hit) return hit;
  }
  return [...chat].sort((a, b) => b.size - a.size)[0]?.name ?? null;
}

/** Comments use a fast model (unless pinned); posts and ideas use the best one. */
export function pickModelFor(models: OllamaModel[], s: Pick<Settings, 'chatModel' | 'preferredModel' | 'commentModel'>, purpose: Purpose = 'quality'): string | null {
  const quality = pickChatModel(models, s);
  if (purpose === 'quality') return quality;
  // Comments, rewrites and Polish: the fast model by default (light on a 16 GB Mac);
  // 'same' = the writing model; or a specific model you picked in Settings.
  const names = models.filter((m) => !/embed/i.test(m.name)).map((m) => m.name);
  if (s.commentModel === 'same') return quality;
  if (!s.commentModel || s.commentModel === 'fast') {
    for (const p of FAST_PREFERENCE) {
      const hit = names.find((n) => n === p || (!p.includes(':') && n.startsWith(`${p}:`)));
      if (hit && !/1b|0\.5b|1\.5b/.test(hit)) return hit;
    }
  }
  if (s.commentModel && s.commentModel !== 'same' && names.includes(s.commentModel)) return s.commentModel;
  return quality;
}

export function pickEmbedModel(models: OllamaModel[], s: Pick<Settings, 'embedModel'>): string | null {
  const names = models.map((m) => m.name);
  if (s.embedModel && names.includes(s.embedModel)) return s.embedModel;
  return names.find((n) => /mxbai/i.test(n)) ?? names.find((n) => /embed/i.test(n)) ?? null;
}

export interface AIStatus {
  ok: boolean;
  provider: Settings['provider'];
  models?: string[];
  chatModel?: string | null;
  fastModel?: string | null;
  embedModel?: string | null;
  preferredModel?: string;
  preferredInstalled?: boolean;
  error?: string | null;
  help?: string | null;
}

export async function aiStatus(s: Settings): Promise<AIStatus> {
  if (s.provider === 'gemini') {
    return s.geminiKey
      ? { ok: true, provider: 'gemini', chatModel: s.geminiModel }
      : { ok: false, provider: 'gemini', error: 'Add a Gemini API key in Settings.' };
  }
  try {
    const models = await ollamaModels(s);
    const chatModel = pickChatModel(models, s);
    return {
      ok: !!chatModel,
      provider: 'ollama',
      models: models.map((m) => m.name),
      chatModel,
      fastModel: pickModelFor(models, s, 'fast'),
      embedModel: pickEmbedModel(models, s),
      preferredModel: s.preferredModel,
      preferredInstalled: models.some((m) => m.name === s.preferredModel),
      error: chatModel ? null : 'No chat model installed.',
      help: chatModel ? null : `Run: ollama pull ${s.preferredModel}`,
    };
  } catch (e: any) {
    return { ok: false, provider: 'ollama', error: e.message, help: e.help };
  }
}

export interface CompleteOpts {
  system: string; prompt: string; json?: boolean; temperature?: number;
  purpose?: Purpose;
  /** Called with the full text so far, as the model writes it. */
  onText?: (soFar: string) => void;
  /** Cancels the request (you closed the panel, or something you asked for needs the model). */
  signal?: AbortSignal;
  /** 'user' = you're waiting for it; 'background' = draft-ahead or housekeeping. */
  priority?: 'user' | 'background';
  /** Upper bound on the reply length, so the model can't ramble (and keep the GPU busy). */
  maxTokens?: number;
}

// ----- one request at a time -----
// Several requests at once all share the same GPU (and Chrome's scrolling with it), so each takes far
// longer. Requests wait their turn; yours go first and stop background work that is running.
interface Slot { prio: 'user' | 'background'; ctrl: AbortController }
let running: Slot | null = null;
const waiting: { prio: Slot['prio']; go: () => void }[] = [];

async function acquire(prio: Slot['prio'], ctrl: AbortController): Promise<Slot> {
  while (running) {
    if (prio === 'user' && running.prio === 'background') running.ctrl.abort();
    await new Promise<void>((go) => waiting.push({ prio, go }));
    if (ctrl.signal.aborted) throw new AIError('failed', 'Cancelled.');
  }
  running = { prio, ctrl };
  return running;
}
function release(slot: Slot) {
  if (running === slot) running = null;
  const i = waiting.findIndex((w) => w.prio === 'user');
  const next = waiting.splice(i >= 0 ? i : 0, 1)[0];
  next?.go();
}
/** True while the model is busy with something (draft-ahead uses this to stay out of the way). */
export const aiBusy = () => !!running || waiting.length > 0;

async function ollamaChat(s: Settings, o: CompleteOpts) {
  const model = pickModelFor(await ollamaModels(s), s, o.purpose);
  if (!model) throw new AIError('no_model', 'No chat model installed in Ollama.', `Run: ollama pull ${s.preferredModel}`);
  const options: Record<string, unknown> = { temperature: o.temperature ?? (o.purpose === 'fast' ? 0.6 : 0.8), num_ctx: NUM_CTX };
  if (o.maxTokens) options.num_predict = o.maxTokens;
  const payload: Record<string, unknown> = {
    model,
    stream: true, // always streamed, so a cancel stops the model right away
    keep_alive: keepAlive(s),
    messages: [{ role: 'system', content: o.system }, { role: 'user', content: o.prompt }],
    options,
  };
  if (o.json) payload.format = 'json';
  if (THINKING.test(model)) payload.think = false;

  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  o.signal?.addEventListener('abort', onAbort);
  if (o.signal?.aborted) throw new AIError('failed', 'Cancelled.');
  const slot = await acquire(o.priority ?? 'user', ctrl);
  let idle = setTimeout(() => ctrl.abort(), 240_000); // a 9B model may take a while to load and start
  try {
    const res = await fetch(`${s.ollamaUrl}/api/chat`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: ctrl.signal,
    }).catch(() => { throw new AIError(ctrl.signal.aborted ? 'failed' : 'offline', ctrl.signal.aborted ? 'Cancelled.' : 'Ollama is not running.', ctrl.signal.aborted ? undefined : 'Open the Ollama app and try again.'); });
    if (!res.ok || !res.body) throw new AIError('failed', `Ollama error ${res.status}: ${await res.text().catch(() => '')}`.trim());
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    let text = '';
    for (;;) {
      const { done, value } = await reader.read().catch(() => { throw new AIError('failed', 'Cancelled.'); });
      if (done) break;
      clearTimeout(idle);
      idle = setTimeout(() => ctrl.abort(), 60_000);
      buf += dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        const msg = JSON.parse(line);
        if (msg.error) throw new AIError('failed', `Ollama error: ${msg.error}`);
        const piece = msg.message?.content || '';
        if (piece) { text += piece; o.onText?.(text); }
      }
    }
    return { text, model };
  } finally {
    clearTimeout(idle);
    o.signal?.removeEventListener('abort', onAbort);
    release(slot);
  }
}

/** Load the model into memory ahead of time so the first draft doesn't wait for it. */
export async function warmUp(s: Settings, purpose: Purpose = 'fast') {
  if (s.provider !== 'ollama') return null;
  const model = pickModelFor(await ollamaModels(s), s, purpose);
  if (!model) return null;
  await fetchJSON(`${s.ollamaUrl}/api/generate`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, keep_alive: keepAlive(s), options: { num_ctx: NUM_CTX } }),
  }, 120_000);
  return model;
}

/** "models/gemini-2.5-flash is no longer available ... use models/gemini-3.5-flash-lite" -> the suggested model. */
export function geminiReplacement(message: string): string | undefined {
  if (!/no longer available|not found|deprecated|retired/i.test(message)) return undefined;
  return message.match(/use (?:models\/)?(gemini-[\w.-]+?)(?=[\s,.;)]*(?:\s|$))/i)?.[1];
}

async function geminiRequest(s: Settings, model: string, o: CompleteOpts) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  return fetchJSON(url, {
    method: 'POST',
    // Key in a header, not the URL, so it never shows up in logs or error messages.
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': s.geminiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: o.system }] },
      contents: [{ role: 'user', parts: [{ text: o.prompt }] }],
      generationConfig: {
        temperature: o.temperature ?? 0.8,
        ...(o.json ? { responseMimeType: 'application/json' } : {}),
      },
    }),
  }, 60_000);
}

async function geminiChat(s: Settings, o: CompleteOpts) {
  if (!s.geminiKey) throw new AIError('bad_key', 'No Gemini API key set.', 'Add one in Settings, or switch back to Ollama.');
  let model = s.geminiModel.trim().replace(/^models\//, '') || 'gemini-3.5-flash-lite';
  let r = await geminiRequest(s, model, o);
  // Google retired the model: it names the replacement. Switch to it, remember it, retry once.
  const next = !r.ok && r.status === 404 ? geminiReplacement(String(r.body?.error?.message || '')) : undefined;
  if (next && next !== model) {
    model = next;
    r = await geminiRequest(s, model, o);
    if (r.ok) {
      const { saveSettings } = await import('./settings');
      await saveSettings({ geminiModel: model }).catch(() => {});
    }
  }
  if (!r.ok) {
    const msg = String(r.body?.error?.message || '');
    if (r.status === 404) throw new AIError('failed', `Gemini model "${model}" isn't available: ${msg}`, 'Set a current model in Settings, e.g. gemini-3.5-flash-lite.');
    throw new AIError(r.status === 400 || r.status === 401 || r.status === 403 ? 'bad_key' : 'failed', `Gemini error ${r.status}: ${msg}`);
  }
  const text = (r.body.candidates?.[0]?.content?.parts || []).filter((p: any) => !p.thought).map((p: any) => p.text || '').join('');
  o.onText?.(text);
  return { text, model };
}

export function complete(s: Settings, o: CompleteOpts) {
  return s.provider === 'gemini' ? geminiChat(s, o) : ollamaChat(s, o);
}

export function parseLooseJSON(text = ''): any {
  const cleaned = text.replace(/```(?:json)?/gi, '').trim();
  try { return JSON.parse(cleaned); } catch { /* try harder */ }
  const a = cleaned.indexOf('{'), b = cleaned.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(cleaned.slice(a, b + 1)); } catch { /* give up */ } }
  return null;
}

/**
 * Read items out of JSON that is still being written, e.g. {"drafts":[{"angle":"A","text":"Hel
 * -> [{angle:'A', text:'Hel'}]. Lets the UI show words as they arrive.
 */
export function partialItems(soFar: string): { angle: string; text: string }[] {
  const out: { angle: string; text: string }[] = [];
  const re = /"angle"\s*:\s*"((?:[^"\\]|\\.)*)"\s*,\s*"text"\s*:\s*"((?:[^"\\]|\\.)*)("?)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(soFar))) {
    let t = m[2];
    if (!m[3]) t = t.replace(/\\(u[0-9a-fA-F]{0,3})?$/, ''); // cut a half-written escape at the end
    out.push({ angle: unescape(m[1]), text: unescape(t) });
  }
  return out;
}
function unescape(s: string) {
  try { return JSON.parse(`"${s}"`); } catch { return s.replace(/\\n/g, '\n').replace(/\\"/g, '"'); }
}

export async function completeJSON<T = any>(s: Settings, o: CompleteOpts): Promise<{ data: T; model: string }> {
  const { text, model } = await complete(s, { ...o, json: true });
  // A length cap can cut the JSON short: keep the replies that were complete.
  const data = parseLooseJSON(text) ?? (partialItems(text).length ? { drafts: partialItems(text).filter((d) => d.text.trim()) } : null);
  if (!data) throw new AIError('failed', 'The model returned something that was not valid JSON. Try regenerating.');
  return { data, model };
}

/** Embeddings always run locally via Ollama. Returns null when unavailable. */
export async function embed(s: Settings, texts: string[]): Promise<number[][] | null> {
  if (!texts.length) return [];
  try {
    const model = pickEmbedModel(await ollamaModels(s), s);
    if (!model) return null;
    const r = await fetchJSON(`${s.ollamaUrl}/api/embed`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, input: texts.map((t) => t.slice(0, 2000)) }),
    }, 60_000);
    return r.ok ? r.body.embeddings ?? null : null;
  } catch {
    return null;
  }
}
