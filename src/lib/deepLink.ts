// PR-038: push notifications (and any shared link) open `/?view=messages&thread=<id>`.
// This reads those params once on load. `view` matches an AppView value
// case-insensitively; `thread` is a pulse conversation id and only applies to
// Messages, where it is handed over as the pulse_focus_conversation sentinel.

import { AppView } from '../types';

export const DEEP_LINK_PARAMS = ['view', 'thread'] as const;
export const CONVERSATION_FOCUS_KEY = 'pulse_focus_conversation';

export interface DeepLink {
  view?: AppView;
  conversationId?: string;
}

export function readDeepLink(search: string): DeepLink {
  const params = new URLSearchParams(search);
  const raw = params.get('view');
  if (!raw) return {};
  const view = (Object.values(AppView) as string[]).find((v) => v === raw.trim().toUpperCase()) as AppView | undefined;
  if (!view) return {};
  const thread = params.get('thread')?.trim();
  return view === AppView.MESSAGES && thread ? { view, conversationId: thread } : { view };
}

/** The current URL with the deep-link params removed. */
export function stripDeepLink(href: string): string {
  const url = new URL(href);
  DEEP_LINK_PARAMS.forEach((p) => url.searchParams.delete(p));
  return url.pathname + url.search + url.hash;
}
