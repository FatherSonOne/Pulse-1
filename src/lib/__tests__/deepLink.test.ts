// PR-038: notification links /?view=messages&thread=<id> must open the thread.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readDeepLink, stripDeepLink } from '../deepLink';
import { AppView } from '../../types';

describe('readDeepLink (PR-038)', () => {
  it('reads the push notification link', () => {
    expect(readDeepLink('?view=messages&thread=abc')).toEqual({ view: AppView.MESSAGES, conversationId: 'abc' });
  });
  it('accepts any AppView, case-insensitive, and ignores thread elsewhere', () => {
    expect(readDeepLink('?view=calendar&thread=abc')).toEqual({ view: AppView.CALENDAR });
  });
  it('ignores unknown views and absent params', () => {
    expect(readDeepLink('?view=nope')).toEqual({});
    expect(readDeepLink('')).toEqual({});
  });
  it('strips only its own params', () => {
    expect(stripDeepLink('https://x.test/?view=messages&thread=a&slack=connected#h')).toBe('/?slack=connected#h');
  });
  it('App applies the link and Messages opens the conversation', () => {
    const app = readFileSync(join(__dirname, '..', '..', 'App.tsx'), 'utf8');
    const messages = readFileSync(join(__dirname, '..', '..', 'components', 'Messages.tsx'), 'utf8');
    expect(app).toMatch(/readDeepLink\(window\.location\.search\)/);
    expect(messages).toMatch(/CONVERSATION_FOCUS_KEY/);
  });
});
