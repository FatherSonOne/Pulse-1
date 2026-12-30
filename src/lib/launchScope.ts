/**
 * Launch scope: which sections are part of Pulse v1 (small teams), and which
 * are held back until after launch.
 *
 * Held back: Email, SMS, Summit, War Room and Slack Channels. Nothing here
 * deletes or disables their code. Each one already has a switch; this module
 * is the single place that maps a section to its switch, so every entry point
 * (sidebar, phone nav, command palette, keyboard chords, Dashboard, the
 * assistant, deep links, voice commands) asks the same question:
 *
 *   Email           features.emailEnabled            Settings → Features & Labs
 *   Summit          features.experimentalEnabled     Settings → Features & Labs
 *   War Room        features.experimentalEnabled     Settings → Features & Labs
 *   Slack Channels  features.slackChannelsGrounding  Settings → Features & Labs
 *   SMS             inAppSms                         src/lib/featureFlags.ts
 *
 * While a switch is off (the default for all five), its section has no entry
 * point at all, and a stray link to it lands on the fallback section below.
 * Turning the switch on brings the section back exactly as it was.
 *
 * To bring a section back for everyone after launch, change its default in
 * FeatureContext.DEFAULT_FEATURES (and bump FLAGS_VERSION), or `enabled` in
 * featureFlags.ts for SMS. No change is needed in this file.
 */

import { AppView } from '../types';
import { useFeatureFlag } from './featureFlags';

/** The three FeatureContext switches the launch scope reads. */
export interface LaunchScopeFlags {
  emailEnabled: boolean;
  experimentalEnabled: boolean;
  slackChannelsGrounding: boolean;
}

type ScopeSwitch = keyof LaunchScopeFlags | 'inAppSms';

interface PostLaunchSection {
  /** The switch that brings the section back. */
  switchedBy: ScopeSwitch;
  /** Where a stray link lands while the section is off. */
  fallback: AppView;
}

/** Sections held back until after the v1 launch. */
export const POST_LAUNCH_SECTIONS: Partial<Record<AppView, PostLaunchSection>> = {
  [AppView.EMAIL]: { switchedBy: 'emailEnabled', fallback: AppView.MESSAGES },
  [AppView.SMS]: { switchedBy: 'inAppSms', fallback: AppView.MESSAGES },
  [AppView.SLACK_CHANNELS]: { switchedBy: 'slackChannelsGrounding', fallback: AppView.MESSAGES },
  [AppView.LIVE]: { switchedBy: 'experimentalEnabled', fallback: AppView.DASHBOARD },
  [AppView.LIVE_AI]: { switchedBy: 'experimentalEnabled', fallback: AppView.DASHBOARD },
};

const ALL_OFF: LaunchScopeFlags = {
  emailEnabled: false,
  experimentalEnabled: false,
  slackChannelsGrounding: false,
};

// Same key FeatureContext persists under (see also src/lib/emailFeature.ts).
const FLAGS_STORAGE_KEY = 'pulse_feature_flags';

/** True when the section can be opened with these switches. */
export function isViewAvailable(view: AppView, flags: LaunchScopeFlags): boolean {
  const section = POST_LAUNCH_SECTIONS[view];
  if (!section) return true;
  if (section.switchedBy === 'inAppSms') {
    // Plain synchronous read despite the `use` prefix (env + URL/localStorage).
    return useFeatureFlag('inAppSms', undefined, false);
  }
  return flags[section.switchedBy] === true;
}

/** The view to show for a requested view: itself, or its fallback while off. */
export function resolveView(view: AppView, flags: LaunchScopeFlags): AppView {
  if (isViewAvailable(view, flags)) return view;
  return POST_LAUNCH_SECTIONS[view]?.fallback ?? AppView.DASHBOARD;
}

/**
 * The switches as FeatureContext last saved them. For code that runs outside
 * FeatureProvider (App's own body, services). React code inside the provider
 * should pass `useFeatures().features` instead, which is reactive.
 */
export function readStoredLaunchScopeFlags(): LaunchScopeFlags {
  if (typeof window === 'undefined') return ALL_OFF;
  try {
    const raw = window.localStorage.getItem(FLAGS_STORAGE_KEY);
    if (!raw) return ALL_OFF; // nothing saved yet: every held-back section is off
    const saved = JSON.parse(raw) as Partial<Record<keyof LaunchScopeFlags, unknown>> | null;
    return {
      emailEnabled: saved?.emailEnabled === true,
      experimentalEnabled: saved?.experimentalEnabled === true,
      slackChannelsGrounding: saved?.slackChannelsGrounding === true,
    };
  } catch {
    return ALL_OFF;
  }
}

/** isViewAvailable against the saved switches (non-React callers). */
export function isViewAvailableNow(view: AppView): boolean {
  return isViewAvailable(view, readStoredLaunchScopeFlags());
}

/** resolveView against the saved switches (non-React callers). */
export function resolveViewNow(view: AppView): AppView {
  return resolveView(view, readStoredLaunchScopeFlags());
}
