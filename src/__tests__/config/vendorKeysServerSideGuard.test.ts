import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

// PR-155: AssemblyAI and ElevenLabs keys used to sit in localStorage and go
// out from the browser with every request. They now live in Vault and only
// the vendor-proxy edge function sends them to the vendors.
const root = resolve(__dirname, '../../..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === '__tests__' || name === 'node_modules') continue;
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.(d|test)\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

const srcFiles = walk(join(root, 'src')).map((p) => ({
  rel: relative(join(root, 'src'), p).replace(/\\/g, '/'),
  text: readFileSync(p, 'utf8'),
}));

describe('PR-155 voice vendor keys stay server-side', () => {
  it('no browser code reads a vendor key from localStorage', () => {
    const hits = srcFiles
      .filter((f) => /localStorage\.getItem\(\s*['"](assemblyai|elevenlabs)_api_key['"]/.test(f.text))
      .map((f) => f.rel);
    expect(hits).toEqual([]);
  });

  it('no browser code sends a key to the AssemblyAI or ElevenLabs REST API', () => {
    // The realtime websocket (wss://, token minted server-side) is the only
    // vendor URL the browser may still open.
    const hits = srcFiles
      .filter((f) => /https:\/\/api\.(assemblyai\.com|elevenlabs\.io)/.test(f.text))
      .map((f) => f.rel);
    expect(hits).toEqual([]);
  });

  it('vendor services no longer take an API key argument', () => {
    const assembly = read('src/services/assemblyService.ts');
    const eleven = read('src/services/elevenLabsService.ts');
    expect(assembly).not.toMatch(/apiKey/);
    expect(eleven).not.toMatch(/apiKey/);
    expect(assembly).toMatch(/callVendor/);
    expect(eleven).toMatch(/callVendor/);
  });

  it('settings never write vendor keys to device storage', () => {
    const settings = read('src/services/settingsService.ts');
    expect(settings).not.toMatch(/assemblyaiApiKey:\s*'assemblyai_api_key'/);
    expect(settings).not.toMatch(/elevenlabsApiKey:\s*'elevenlabs_api_key'/);
    expect(settings).toMatch(/settings\.assemblyaiApiKey = '';/);
    expect(settings).toMatch(/settings\.elevenlabsApiKey = '';/);
  });

  it('Developer Tools are limited to workspace owners and admins', () => {
    const settings = read('src/components/Settings.tsx');
    expect(settings).toMatch(/adminOnlySections = new Set<string>\(isAdmin \? \[\] : \['developer'\]\)/);
    expect(settings).toMatch(/case 'developer':\s*return isAdmin/);
  });

  it('the stored key is readable by the server only', () => {
    const sql = read('supabase/migrations/20261224000000_pr155_user_vendor_keys.sql');
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.read_user_vendor_key_for\(uuid, text\)\s+TO service_role;/);
    expect(sql).toMatch(/REVOKE EXECUTE ON FUNCTION public\.read_user_vendor_key_for\(uuid, text\)\s+FROM PUBLIC, anon, authenticated;/);
    expect(sql).not.toMatch(/GRANT SELECT ON public\.user_vendor_keys/);
    expect(sql).not.toMatch(/vault_secret_id[^;]*TO authenticated/);
  });

  it('vendor-proxy authenticates the caller before reading any key', () => {
    const fn = read('supabase/functions/vendor-proxy/index.ts');
    expect(fn.indexOf('auth.getUser(')).toBeGreaterThan(-1);
    expect(fn.indexOf('auth.getUser(')).toBeLessThan(fn.indexOf("rpc('read_user_vendor_key_for'"));
    expect(read('supabase/config.toml')).toMatch(/\[functions\.vendor-proxy\]/);
  });
});
