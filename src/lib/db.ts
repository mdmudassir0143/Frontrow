// Local database (IndexedDB via Dexie). Lives in the extension's own origin,
// shared by the background worker and the dashboard. Nothing leaves this machine.
import Dexie, { type EntityTable } from 'dexie';
import type { StoredPost, MemoryEvent, VoiceSample, EditPair, SuggestionRow } from './types';

export interface KV { key: string; value: unknown }

export const db = new Dexie('frontrow') as Dexie & {
  posts: EntityTable<StoredPost, 'id'>;
  events: EntityTable<MemoryEvent, 'id'>;
  voice: EntityTable<VoiceSample, 'id'>;
  edits: EntityTable<EditPair, 'id'>;
  suggestions: EntityTable<SuggestionRow, 'key'>;
  kv: EntityTable<KV, 'key'>;
};

db.version(1).stores({
  posts: 'id, lastSeen, score, platform, author',
  events: '++id, t, type, postId',
  voice: 'id, t, kind',
  edits: '++id, t',
  suggestions: 'key, createdAt',
  kv: 'key',
});

export async function kvGet<T>(key: string, fallback: T): Promise<T> {
  const row = await db.kv.get(key);
  return row ? (row.value as T) : fallback;
}

export async function kvSet<T>(key: string, value: T): Promise<void> {
  await db.kv.put({ key, value });
}

export type WeightMap = Record<string, number>;
