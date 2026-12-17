// PR-022: where "Go to source" in the search detail panel takes you, and which
// focus hint lets that section open the exact record. Each focus key below
// has a reader on the target surface:
//   pulse_focus_task    → Decisions & Tasks queue (TriageView, PR-020)
//   pulse_focus_thread  → Messages thread list (PR-020)
//   pulse_focus_contact → ContactsShell
//   cal_event/cal_date  → Calendar URL state (Cockpit PR 1)
// Result types whose ids come from tables the target surface does not read
// (legacy emails/messages, logos_notes, voxer_recordings, archives) navigate
// to the section only, until search is repointed (PR-021 / PR-119).

import type { SearchResult, SearchResultType } from '../services/unifiedSearchService';
import { AppView } from '../types';

export interface SearchSourceTarget {
  view: AppView;
  /** sessionStorage keys to set before navigating. */
  focus: Record<string, string>;
  /** URL query params to set before navigating. */
  urlParams: Record<string, string>;
}

const TYPE_TO_VIEW: Partial<Record<SearchResultType, AppView>> = {
  email: AppView.EMAIL,
  message: AppView.MESSAGES,
  unified_message: AppView.MESSAGES,
  thread: AppView.MESSAGES,
  vox: AppView.RELAY,
  task: AppView.DECISIONS_TASKS,
  event: AppView.CALENDAR,
  contact: AppView.CONTACTS,
  sms: AppView.SMS,
  note: AppView.ARCHIVES,
  archive: AppView.ARCHIVES,
};

const localDateParam = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function searchSourceTarget(result: Pick<SearchResult, 'id' | 'type' | 'timestamp'>): SearchSourceTarget | null {
  const view = TYPE_TO_VIEW[result.type];
  if (!view) return null;
  const focus: Record<string, string> = {};
  const urlParams: Record<string, string> = {};
  switch (result.type) {
    case 'task':
      focus.pulse_focus_task = result.id;
      break;
    case 'thread':
      focus.pulse_focus_thread = result.id;
      break;
    case 'contact':
      focus.pulse_focus_contact = result.id;
      break;
    case 'event': {
      urlParams.cal_event = result.id;
      const start = result.timestamp instanceof Date ? result.timestamp : new Date(result.timestamp);
      if (!Number.isNaN(start.getTime())) {
        urlParams.cal_view = 'week';
        urlParams.cal_date = localDateParam(start);
      }
      break;
    }
    default:
      break;
  }
  return { view, focus, urlParams };
}
