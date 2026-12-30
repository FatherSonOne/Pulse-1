// Launch scope: the phone navigation sheet lists a held-back section only
// while that section's switch is on.
import React from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { FeatureProvider } from '../../../contexts/FeatureContext';
import { AppView } from '../../../types';
import { MobileNavSheet } from '../MobileNavSheet';

const renderSheet = () =>
  render(
    <FeatureProvider>
      <MobileNavSheet view={AppView.DASHBOARD} onNavigate={() => {}} onClose={() => {}} />
    </FeatureProvider>,
  );

const row = (name: RegExp) => screen.queryByRole('button', { name });

describe('MobileNavSheet launch scope', () => {
  beforeEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  it('leaves Email, Slack Channels, Summit and War Room out by default', () => {
    renderSheet();
    expect(row(/^Messages$/)).not.toBeNull();
    expect(row(/^Calendar$/)).not.toBeNull();
    expect(row(/^Email/)).toBeNull();
    expect(row(/^Slack Channels/)).toBeNull();
    expect(row(/^Summit/)).toBeNull();
    expect(row(/^War Room/)).toBeNull();
    expect(screen.queryByText('Experimental')).toBeNull();
  });

  it('brings each one back when its switch is on', () => {
    window.localStorage.setItem(
      'pulse_feature_flags',
      JSON.stringify({ emailEnabled: true, experimentalEnabled: true, slackChannelsGrounding: true }),
    );
    renderSheet();
    expect(row(/^Email$/)).not.toBeNull();
    expect(row(/^Slack Channels$/)).not.toBeNull();
    expect(row(/^Summit$/)).not.toBeNull();
    expect(row(/^War Room$/)).not.toBeNull();
    expect(screen.queryByText('Experimental')).not.toBeNull();
  });
});
