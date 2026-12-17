import { describe, it, expect } from 'vitest';
import { resolveBackendUrl, DEV_BACKEND_URL, UNCONFIGURED_BACKEND_URL } from '../backend';

// PR-048: a production build without VITE_BACKEND_URL must not call localhost.
describe('PR-048 resolveBackendUrl', () => {
  it('uses the configured origin and strips a trailing slash', () => {
    expect(resolveBackendUrl('https://pulse-api.example.com/', false)).toBe('https://pulse-api.example.com');
  });
  it('falls back to the local server only in development', () => {
    expect(resolveBackendUrl(undefined, true)).toBe(DEV_BACKEND_URL);
  });
  it('fails loudly in production instead of calling localhost', () => {
    expect(resolveBackendUrl(undefined, false)).toBe(UNCONFIGURED_BACKEND_URL);
    expect(resolveBackendUrl('   ', false)).toBe(UNCONFIGURED_BACKEND_URL);
    expect(UNCONFIGURED_BACKEND_URL).toMatch(/\.invalid$/);
  });
});
