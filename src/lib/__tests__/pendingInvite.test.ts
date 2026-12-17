import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { savePendingInvite, takePendingInvite, PENDING_INVITE_KEY, PENDING_INVITE_MAX_AGE_MS } from '../pendingInvite';

// PR-051: a pending invite token kept only in sessionStorage is lost when the
// email-confirmation link opens a new tab.
function mem(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    get length() { return m.size; },
  } as Storage;
}

describe('PR-051 pending invite token', () => {
  it('survives into a new tab (fresh sessionStorage, shared localStorage)', () => {
    const local = mem();
    savePendingInvite('tok-1', local, 1000);
    const newTabSession = mem();
    expect(takePendingInvite(local, newTabSession, 2000)).toBe('tok-1');
    expect(takePendingInvite(local, newTabSession, 3000)).toBeNull();
  });

  it('drops a stale local copy', () => {
    const local = mem();
    savePendingInvite('old', local, 0);
    expect(takePendingInvite(local, mem(), PENDING_INVITE_MAX_AGE_MS + 1)).toBeNull();
  });

  it('still reads a token saved in sessionStorage before the fix', () => {
    const session = mem();
    session.setItem(PENDING_INVITE_KEY, 'legacy');
    expect(takePendingInvite(mem(), session)).toBe('legacy');
    expect(session.getItem(PENDING_INVITE_KEY)).toBeNull();
  });

  it('the invite page and workspace loader use it instead of sessionStorage', () => {
    const page = readFileSync(resolve(__dirname, '../../components/WorkspaceInviteAccept.tsx'), 'utf8');
    const ctx = readFileSync(resolve(__dirname, '../../contexts/WorkspaceContext.tsx'), 'utf8');
    expect(page).toMatch(/savePendingInvite\(token, localStorage\)/);
    expect(page).not.toMatch(/sessionStorage\.setItem/);
    expect(ctx).toMatch(/takePendingInvite\(localStorage, sessionStorage\)/);
  });
});
