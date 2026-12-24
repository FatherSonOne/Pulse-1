import { describe, it, expect, vi, beforeEach } from 'vitest';

const rpc = vi.fn();
vi.mock('../supabase', () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpc(...args),
    functions: { invoke: vi.fn() },
    from: vi.fn(),
  },
}));

import { migrateLegacyVendorKeys, keyHint } from '../vendorProxy';

class MemoryStorage implements Storage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.has(k) ? (this.m.get(k) as string) : null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, v); }
}

const A = 'aaaaaaaaaaaaaaaaaaaaaaaa1234';
const E = 'eeeeeeeeeeeeeeeeeeeeeeee5678';

describe('PR-155 migrateLegacyVendorKeys', () => {
  beforeEach(() => rpc.mockReset());

  it('moves browser keys to the server and wipes every browser copy', async () => {
    rpc.mockResolvedValue({ error: null });
    const s = new MemoryStorage();
    s.setItem('assemblyai_api_key', A);
    s.setItem('pulse_settings', JSON.stringify({ theme: 'dark', assemblyaiApiKey: A, elevenlabsApiKey: E }));

    const moved = await migrateLegacyVendorKeys(s);

    expect(moved.sort()).toEqual(['assemblyai', 'elevenlabs']);
    expect(rpc).toHaveBeenCalledWith('save_user_vendor_key', { p_vendor: 'assemblyai', p_key: A, p_hint: '••••1234' });
    expect(rpc).toHaveBeenCalledWith('save_user_vendor_key', { p_vendor: 'elevenlabs', p_key: E, p_hint: '••••5678' });
    expect(s.getItem('assemblyai_api_key')).toBeNull();
    const settings = JSON.parse(s.getItem('pulse_settings') as string);
    expect(settings).toEqual({ theme: 'dark', assemblyaiApiKey: '', elevenlabsApiKey: '' });
  });

  it('keeps a key in the browser when the server save fails, so nothing is lost', async () => {
    rpc.mockResolvedValue({ error: { message: 'boom' } });
    const s = new MemoryStorage();
    s.setItem('elevenlabs_api_key', E);

    const moved = await migrateLegacyVendorKeys(s);

    expect(moved).toEqual([]);
    expect(s.getItem('elevenlabs_api_key')).toBe(E);
  });

  it('does nothing when no key is stored', async () => {
    const s = new MemoryStorage();
    expect(await migrateLegacyVendorKeys(s)).toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('hint shows only the last four characters', () => {
    expect(keyHint(`  ${A} `)).toBe('••••1234');
  });
});
