// Launch scope (PR-008 / PR-014 / PR-018): Email, SMS, Summit, War Room and
// Slack Channels are held back until after the v1 launch. While a section's
// switch is off it must have no entry point, and a stray link must land on an
// in-scope section. With the switch on, nothing changes.
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AppView } from '../../types';
import {
  POST_LAUNCH_SECTIONS,
  isViewAvailable,
  isViewAvailableNow,
  readStoredLaunchScopeFlags,
  resolveView,
  resolveViewNow,
  type LaunchScopeFlags,
} from '../launchScope';

const OFF: LaunchScopeFlags = { emailEnabled: false, experimentalEnabled: false, slackChannelsGrounding: false };
const ON: LaunchScopeFlags = { emailEnabled: true, experimentalEnabled: true, slackChannelsGrounding: true };
const HELD_BACK = [AppView.EMAIL, AppView.SMS, AppView.LIVE, AppView.LIVE_AI, AppView.SLACK_CHANNELS];
const src = (...parts: string[]) => readFileSync(join(__dirname, '..', '..', ...parts), 'utf8');

describe('launch scope', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState({}, '', '/');
  });

  it('holds back exactly Email, SMS, Summit, War Room and Slack Channels', () => {
    expect(Object.keys(POST_LAUNCH_SECTIONS).sort()).toEqual([...HELD_BACK].sort());
  });

  it('every section in the v1 scope is always available', () => {
    const inScope = (Object.values(AppView) as AppView[]).filter(v => !HELD_BACK.includes(v));
    expect(inScope).toContain(AppView.MESSAGES);
    for (const view of inScope) {
      expect(isViewAvailable(view, OFF)).toBe(true);
      expect(resolveView(view, OFF)).toBe(view);
    }
  });

  it('a held-back section is unavailable while its switch is off', () => {
    for (const view of HELD_BACK) expect(isViewAvailable(view, OFF)).toBe(false);
  });

  it('each switch brings back only its own sections', () => {
    expect(isViewAvailable(AppView.EMAIL, { ...OFF, emailEnabled: true })).toBe(true);
    expect(isViewAvailable(AppView.LIVE, { ...OFF, emailEnabled: true })).toBe(false);
    expect(isViewAvailable(AppView.LIVE, { ...OFF, experimentalEnabled: true })).toBe(true);
    expect(isViewAvailable(AppView.LIVE_AI, { ...OFF, experimentalEnabled: true })).toBe(true);
    expect(isViewAvailable(AppView.SLACK_CHANNELS, { ...OFF, slackChannelsGrounding: true })).toBe(true);
    // SMS has its own flag (inAppSms, off for v1); the Labs switches do not open it.
    expect(isViewAvailable(AppView.SMS, ON)).toBe(false);
  });

  it('a stray link lands on an in-scope section', () => {
    expect(resolveView(AppView.EMAIL, OFF)).toBe(AppView.MESSAGES);
    expect(resolveView(AppView.SMS, OFF)).toBe(AppView.MESSAGES);
    expect(resolveView(AppView.SLACK_CHANNELS, OFF)).toBe(AppView.MESSAGES);
    expect(resolveView(AppView.LIVE, OFF)).toBe(AppView.DASHBOARD);
    expect(resolveView(AppView.LIVE_AI, OFF)).toBe(AppView.DASHBOARD);
    for (const view of HELD_BACK) expect(HELD_BACK).not.toContain(resolveView(view, OFF));
    expect(resolveView(AppView.EMAIL, ON)).toBe(AppView.EMAIL);
  });

  it('reads the switches FeatureContext saved, and treats anything else as off', () => {
    expect(readStoredLaunchScopeFlags()).toEqual(OFF);
    expect(isViewAvailableNow(AppView.EMAIL)).toBe(false);
    expect(resolveViewNow(AppView.LIVE_AI)).toBe(AppView.DASHBOARD);

    window.localStorage.setItem('pulse_feature_flags', JSON.stringify({ emailEnabled: true, experimentalEnabled: 'yes' }));
    expect(readStoredLaunchScopeFlags()).toEqual({ ...OFF, emailEnabled: true });
    expect(resolveViewNow(AppView.EMAIL)).toBe(AppView.EMAIL);

    window.localStorage.setItem('pulse_feature_flags', '{not json');
    expect(readStoredLaunchScopeFlags()).toEqual(OFF);
  });

  it('the defaults keep all five sections off', () => {
    const ctx = src('contexts', 'FeatureContext.tsx');
    expect(ctx).toMatch(/emailEnabled: false,/);
    expect(ctx).toMatch(/experimentalEnabled: false,/);
    expect(ctx).toMatch(/slackChannelsGrounding: false,/);
    expect(src('lib', 'featureFlags.ts')).toMatch(/inAppSms: \{\s*enabled: false,/);
  });

  it('every entry point asks launchScope', () => {
    const app = src('App.tsx');
    // App's one view setter is the guard, and the palette list is filtered.
    expect(app).toMatch(/const \[view, setViewRaw\] = useState<AppView>/);
    expect(app).toMatch(/setViewRaw\(prev => resolveViewNow\(/);
    expect(app).toMatch(/\.filter\(n => isViewAvailable\(n\.view, features\)\)/);
    expect(app.match(/setViewRaw\(/g)).toHaveLength(1);

    expect(src('components', 'Sidebar', 'Sidebar.tsx')).toMatch(/\{visibleSections\.map\(/);
    expect(src('components', 'MobileChrome', 'MobileNavSheet.tsx')).toMatch(/isViewAvailable\(item\.view, features\)/);
    expect(src('components', 'KeyboardChordsLayer.tsx')).toMatch(/CHORDS\.filter\(c => isViewAvailable\(c\.view, features\)\)/);
    expect(src('components', 'Dashboard.tsx')).toMatch(/\{summitStripAvailable && \(/);
    expect(src('components', 'Dashboard', 'PulseNudgesWidget.tsx')).toMatch(/\{warRoomAvailable \? \(/);
    expect(src('components', 'PulseAssistant', 'PulseAssistant.tsx')).toMatch(/isViewAvailableNow\(AppView\.LIVE\)/);
    expect(src('components', 'search', 'FacetCockpit.tsx')).toMatch(/\{facetTypes\.map\(/);
  });
});
