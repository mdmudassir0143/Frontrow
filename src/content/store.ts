// Tiny store shared by the page scanner and the React panel.
import { useSyncExternalStore } from 'react';
import type { OwnProfile, Platform, ScrapedPost } from '@/lib/types';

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
  /** The comment box you're typing in, and which post it belongs to. */
  editor: { postId: string; el: HTMLElement } | null;
  /** Replies written in the background ("quiet" mode), per post. */
  ready: Record<string, { state: 'writing' | 'ready' | 'error'; count: number }>;
  /** Posts prepared in quiet mode, so the panel opens instantly. */
  prepared: Record<string, PanelPost>;
  /** Your own reply to polish when the panel opens. */
  ownText: string | null;
  /** Light/dark choice; 'auto' follows the site's own theme. */
  theme: 'auto' | 'light' | 'dark';
  /** Set when you're on your own profile page (for "Set up Frontrow from my profile"). */
  ownProfile: OwnProfile | null;
}

let state: ContentState = {
  panelOpen: false, post: null, ownPage: false, ownPostsOnPage: 0, paused: false, onboarded: true,
  editor: null, ready: {}, prepared: {}, ownText: null, theme: 'auto', ownProfile: null,
};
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

export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
