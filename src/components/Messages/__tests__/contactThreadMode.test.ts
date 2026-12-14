// PR-108 (platform review): a message typed in a contact thread was saved only
// to the author's own legacy table and marked "delivered" by a one-second
// timer, so it reached no one. Decided 2026-12-11 (option A): contacts who are
// Pulse users go to a real conversation; everyone else gets an invite prompt
// and no composer. These tests pin which mode a legacy thread is in.

import { describe, it, expect } from 'vitest';
import { contactThreadMode, canSendInLegacyThread } from '../contactThreadMode';

const base: { id: string; name: string; email: string; phone?: string; pulseUserId?: string } = {
  id: 'c1',
  name: 'Dana',
  email: 'dana@example.com',
};

describe('contactThreadMode', () => {
  it('routes a contact who is a Pulse user to the real conversation', () => {
    expect(contactThreadMode({ ...base, pulseUserId: 'u2' }, { isBot: false, canSendNativeSms: false })).toBe('pulse');
  });

  it('hands a phone contact to the device SMS app on native', () => {
    expect(contactThreadMode({ ...base, phone: '+15550100' }, { isBot: false, canSendNativeSms: true })).toBe('sms');
  });

  it('shows the invite prompt for an email-only contact (the case the old banner missed)', () => {
    expect(contactThreadMode(base, { isBot: false, canSendNativeSms: false })).toBe('invite');
    expect(contactThreadMode(base, { isBot: false, canSendNativeSms: true })).toBe('invite');
  });

  it('shows the invite prompt for a phone contact on web', () => {
    expect(contactThreadMode({ ...base, phone: '+15550100' }, { isBot: false, canSendNativeSms: false })).toBe('invite');
  });

  it('shows the invite prompt when the thread has no matching contact', () => {
    expect(contactThreadMode(null, { isBot: false, canSendNativeSms: false })).toBe('invite');
  });

  it('keeps the bot chat as it is', () => {
    expect(contactThreadMode(null, { isBot: true, canSendNativeSms: false })).toBe('bot');
  });
});

describe('canSendInLegacyThread', () => {
  it('only the bot chat may send through the legacy thread path', () => {
    expect(canSendInLegacyThread('bot')).toBe(true);
    for (const m of ['pulse', 'sms', 'invite'] as const) expect(canSendInLegacyThread(m)).toBe(false);
  });
});
