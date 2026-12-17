/**
 * PR-051: the invite token of a not-yet-signed-in user was kept in
 * sessionStorage, which is per tab. A brand-new user who signs up by email
 * confirms in a new tab (the confirmation link), so the token was gone and
 * the invite was never accepted. It now lives in localStorage with a
 * timestamp; the old sessionStorage slot is still read for tokens saved
 * before this change.
 */
export const PENDING_INVITE_KEY = 'pulse_pending_invite_token';

/** Invites expire server-side (accept_workspace_invite checks expires_at); this only bounds the local copy. */
export const PENDING_INVITE_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function savePendingInvite(token: string, local: StorageLike, now = Date.now()): void {
  local.setItem(PENDING_INVITE_KEY, JSON.stringify({ token, savedAt: now }));
}

/** Returns the pending token (once) and clears every copy of it. */
export function takePendingInvite(local: StorageLike, session: StorageLike | null, now = Date.now()): string | null {
  let token: string | null = null;
  const raw = local.getItem(PENDING_INVITE_KEY);
  if (raw) {
    local.removeItem(PENDING_INVITE_KEY);
    try {
      const parsed = JSON.parse(raw) as { token?: unknown; savedAt?: unknown };
      if (typeof parsed.token === 'string' && typeof parsed.savedAt === 'number' && now - parsed.savedAt <= PENDING_INVITE_MAX_AGE_MS) {
        token = parsed.token;
      }
    } catch {
      // Unreadable entry: drop it.
    }
  }
  const legacy = session?.getItem(PENDING_INVITE_KEY) ?? null;
  if (legacy) {
    session?.removeItem(PENDING_INVITE_KEY);
    token = token ?? legacy;
  }
  return token;
}
