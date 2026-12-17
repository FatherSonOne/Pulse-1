import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// PR-045: the guide described a Dashboard web search and Mini Pulse AI, eight
// analytics modes with PDF/CSV/Excel export, and Archives export to
// Markdown/PDF/CSV with Slack sharing. None of these are on screen.
const guide = readFileSync(resolve(__dirname, '../guideData.ts'), 'utf8');

describe('PR-045 guide matches the product', () => {
  it.each([
    'AI Web Search',
    'Mini Pulse AI',
    '8 analytics modes',
    'PDF, CSV, or Excel',
    'Markdown, PDF, or CSV',
    'email, Slack, or shareable URL',
    "id: 'kudos'",
    "id: 'predictions'",
  ])('no longer claims "%s"', (claim) => {
    expect(guide).not.toContain(claim);
  });

  it('describes the Analytics tabs and Archives Drive export that ship', () => {
    expect(guide).toContain('Briefing (opens first) and Message Analytics');
    expect(guide).toContain('Export to Google Drive');
  });

  it('the Analytics view renders only Briefing and Message Analytics', () => {
    const home = readFileSync(resolve(__dirname, '../../Analytics/AnalyticsHome.tsx'), 'utf8');
    expect(home).toMatch(/'briefing' \| 'messages'/);
  });
});
