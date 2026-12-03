// Tiny store shared by the page scanner and the React panel.
import { useSyncExternalStore } from 'react';
import type { Platform, ScrapedPost } from '@/lib/types';

export interface PanelPost {
  id: string;
  platform: Platform;
  author: string;
  text: string;
  url: string;
  score: number;
  reasons: string[];
  /** The scraped post, so drafts work even when memory is paused. */
  scraped?: ScrapedPost;
}

export interface ContentState {
  panelOpen: boolean;
  post: PanelPost | null;
  ownPage: boolean;
  ownPostsOnPage: number;
  paused: boolean;
  onboarded: boolean;
}

let state: ContentState = { panelOpen: false, post: null, ownPage: false, ownPostsOnPage: 0, paused: false, onboarded: true };
const listeners = new Set<() => void>();

export function setState(patch: Partial<ContentState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function getState() {
  return state;
}

export function useContentState() {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => state);
}
