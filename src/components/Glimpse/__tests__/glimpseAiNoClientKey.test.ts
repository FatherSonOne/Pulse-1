// PR-027: Glimpse's Summarize and Smart replies must not require a client-side
// Gemini key; relayAIService calls the server-side AI router.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const glimpse = readFileSync(join(__dirname, '..', 'Glimpse.tsx'), 'utf8');
const relay = readFileSync(join(__dirname, '..', '..', '..', 'services', 'relay', 'relayAIService.ts'), 'utf8');

describe('Glimpse AI actions (PR-027)', () => {
  it('has no client key guard', () => {
    expect(glimpse).not.toMatch(/Gemini API key not configured/);
    expect(glimpse).not.toMatch(/if \(!apiKey\)/);
  });

  it('relayAIService documents apiKey as unused (server-side router)', () => {
    expect(relay).toMatch(/@param apiKey DEPRECATED — unused\. Router handles keys server-side\./);
  });
});
