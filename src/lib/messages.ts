// Messages between content scripts and the background worker.
import type { Draft, MemoryEvent, OwnProfile, Platform, PostIdea, ScrapedPost, Settings } from './types';
import type { CustomPostRequest, CustomPostResult, RewriteRequest, ScoreResult } from './engine';
import type { AIStatus } from './ai';
import type { FactCheck } from './factcheck';
import type { CommentThread } from './results';

export type Request =
  | { type: 'posts:seen'; posts: ScrapedPost[] }
  | { type: 'event'; event: Omit<MemoryEvent, 't'> }
  | { type: 'own:samples'; samples: { platform: Platform; kind: 'post' | 'comment'; text: string; source?: string }[] }
  | { type: 'suggest:comment'; postId: string; regenerate?: boolean; post?: ScrapedPost }
  | { type: 'post:focus'; postId: string; platform: Platform }
  | { type: 'ideas:generate'; regenerate?: boolean; auto?: boolean }
  | { type: 'post:custom'; req: CustomPostRequest }
  | { type: 'settings:get' }
  | { type: 'ai:status' }
  | { type: 'paused:set'; paused: boolean }
  | { type: 'dashboard:open'; hash?: string }
  | { type: 'ai:warm' }
  | { type: 'theme:set'; theme: Settings['theme'] }
  | { type: 'identity:detected'; platform: Platform; handle: string }
  | { type: 'health:report'; platform: Platform; ok: boolean; path: string }
  | { type: 'backup:now' }
  | { type: 'outcome:seen'; postId: string; threads: CommentThread[] }
  | { type: 'memory:relearn' }
  | { type: 'profile:import'; profile: OwnProfile }
  | { type: 'brand:learn' }
  | { type: 'profile:fetch'; platform: Platform };

export interface ResponseMap {
  'posts:seen': Record<string, ScoreResult>;
  'event': { ok?: boolean; paused?: boolean };
  'own:samples': { added: number };
  'suggest:comment': { drafts: Draft[]; model: string; usedComments?: number; complete?: boolean; tone?: 'joke' | 'sarcasm' | 'serious' };
  'post:focus': { ok: true };
  'post:custom': CustomPostResult;
  'ideas:generate': { ideas: PostIdea[]; model: string };
  'settings:get': Settings;
  'ai:status': AIStatus;
  'paused:set': { ok: true };
  'dashboard:open': { ok: true };
  'ai:warm': { model: string | null };
  'theme:set': { ok: true };
  'identity:detected': { saved: boolean };
  'health:report': { ok: true };
  'backup:now': { file: string };
  'outcome:seen': { updated: number };
  'memory:relearn': { voiceError?: string };
  'profile:import': { added: number; filled: string[]; suggested: string[] };
  'brand:learn': import('./brand').BrandLearned;
  'profile:fetch': { added: number; filled: string[]; suggested: string[]; name: string; posts: number };
}

export type Reply<T extends Request['type']> = { ok: true; data: ResponseMap[T] } | { ok: false; error: string; help?: string; code?: string };

export async function send<T extends Request['type']>(msg: Extract<Request, { type: T }>): Promise<ResponseMap[T]> {
  const res = (await browser.runtime.sendMessage(msg)) as Reply<T> | undefined;
  if (!res) throw Object.assign(new Error('Frontrow was updated — reload this page.'), { help: '' });
  if (!res.ok) throw Object.assign(new Error(res.error), { help: res.help, code: res.code });
  return res.data;
}

// ----- streaming over a port: words show up as the model writes them -----

export type StreamRequest =
  | { kind: 'comment'; postId: string; regenerate?: boolean; post?: ScrapedPost; mode?: 'quick' | 'more' }
  | { kind: 'custom'; req: CustomPostRequest }
  | { kind: 'rewrite'; req: RewriteRequest };
export type StreamMessage =
  | { type: 'partial'; items: Draft[] }
  | { type: 'done'; data: any }
  | { type: 'error'; error: string; help?: string; code?: string };
export const STREAM_PORT = 'frontrow-stream';

export function stream(req: Extract<StreamRequest, { kind: 'comment' }>, onPartial: (d: Draft[]) => void, signal?: AbortSignal): Promise<ResponseMap['suggest:comment']>;
export function stream(req: Extract<StreamRequest, { kind: 'custom' }>, onPartial: (d: Draft[]) => void, signal?: AbortSignal): Promise<CustomPostResult>;
export function stream(req: Extract<StreamRequest, { kind: 'rewrite' }>, onPartial: (d: Draft[]) => void, signal?: AbortSignal): Promise<{ text: string; model: string; options?: Draft[]; check?: FactCheck }>;
export function stream(req: StreamRequest, onPartial: (d: Draft[]) => void, signal?: AbortSignal): Promise<any> {
  return new Promise((resolve, reject) => {
    let port: ReturnType<typeof browser.runtime.connect>;
    try {
      port = browser.runtime.connect({ name: STREAM_PORT });
    } catch {
      reject(Object.assign(new Error('Frontrow was updated — reload this page.'), { help: '' }));
      return;
    }
    let settled = false;
    port.onMessage.addListener((m: StreamMessage) => {
      if (m.type === 'partial') onPartial(m.items);
      else if (m.type === 'done') { settled = true; resolve(m.data); port.disconnect(); }
      else { settled = true; reject(Object.assign(new Error(m.error), { help: m.help, code: m.code })); port.disconnect(); }
    });
    port.onDisconnect.addListener(() => {
      if (!settled) reject(Object.assign(new Error('Frontrow was updated — reload this page.'), { help: '' }));
    });
    // Cancelling closes the channel; the background stops the model for this request.
    signal?.addEventListener('abort', () => {
      if (settled) return;
      settled = true;
      port.disconnect();
      reject(Object.assign(new Error('Cancelled.'), { code: 'cancelled' }));
    }, { once: true });
    port.postMessage(req);
  });
}
