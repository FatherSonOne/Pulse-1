/**
 * contactThreadMode — what a legacy contact thread may do (PR-108, option A
 * decided 2026-12-11).
 *
 * A legacy thread stores messages only in the author's own `messages` rows;
 * nothing is transmitted. So:
 *   pulse  — the contact is a Pulse user: open the real conversation instead
 *   sms    — phone contact on a native app: hand off to the device SMS app
 *   invite — anyone else: no composer, invite them to Pulse
 *   bot    — the Pulse bot chat, which really answers through the legacy path
 */
import type { Contact } from '../../types';

export type ContactThreadMode = 'pulse' | 'sms' | 'invite' | 'bot';

type ContactLike = Pick<Contact, 'phone' | 'pulseUserId'>;

export function contactThreadMode(
  contact: ContactLike | null | undefined,
  opts: { isBot: boolean; canSendNativeSms: boolean },
): ContactThreadMode {
  if (opts.isBot) return 'bot';
  if (contact?.pulseUserId) return 'pulse';
  if (contact?.phone && opts.canSendNativeSms) return 'sms';
  return 'invite';
}

/** Only the bot chat sends through handleSend's legacy path. */
export function canSendInLegacyThread(mode: ContactThreadMode): boolean {
  return mode === 'bot';
}
