// PR-139 (platform review): reading your own profile must not use .single(),
// which makes PostgREST answer 406 for an account with no user_profiles row
// (logged on every page load). maybeSingle() returns null instead.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const { builder, getUser } = vi.hoisted(() => {
  const b: Record<string, ReturnType<typeof vi.fn>> = {};
  b.select = vi.fn(() => b);
  b.eq = vi.fn(() => b);
  b.single = vi.fn(async () => ({ data: null, error: { code: 'PGRST116', message: '0 rows' } }));
  b.maybeSingle = vi.fn(async () => ({ data: null, error: null }));
  return { builder: b, getUser: vi.fn(async () => ({ data: { user: { id: 'user-1' } } })) };
});

vi.mock('../supabase', () => ({
  supabase: { auth: { getUser }, from: vi.fn(() => builder), rpc: vi.fn() },
}));
vi.mock('../../lib/monitoring/analytics', () => ({ trackMessageSent: vi.fn() }));
vi.mock('../../lib/monitoring/sentry', () => ({ captureError: vi.fn(), addBreadcrumb: vi.fn() }));
vi.mock('../ai/getWorkspaceId', () => ({ getCurrentWorkspaceId: vi.fn() }));

import { pulseService } from '../pulseService';

describe('pulseService.getCurrentProfile (PR-139)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('uses maybeSingle so a missing profile is null, not a 406', async () => {
    const profile = await pulseService.getCurrentProfile();
    expect(profile).toBeNull();
    expect(builder.maybeSingle).toHaveBeenCalledTimes(1);
    expect(builder.single).not.toHaveBeenCalled();
  });
});
