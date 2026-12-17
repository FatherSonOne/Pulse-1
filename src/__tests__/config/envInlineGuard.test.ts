import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

// PR-153: any bare/dynamic read of import.meta.env makes Vite inline the whole
// env object, shipping every VITE_ variable (a Resend key and the Gemini key,
// live) to the browser. App code must read env vars by explicit name, and the
// vite plugin must rewrite the bare guard jotai/zustand ship.
const root = resolve(__dirname, '../../..');
const BARE = /import\.meta\.env(\s*\[|\s*\?(?!\.)|\s*\)|\s*;|\s*,)|Object\.(keys|entries|values)\(\s*import\.meta\.env\s*\)/;
// Not imported by the app (secret checker kept for reference; not in the bundle).
const ALLOW = new Set(['utils/envValidation.ts']);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === '__tests__' || name === 'node_modules') continue;
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.d\.ts$/.test(name)) out.push(p);
  }
  return out;
}

describe('PR-153 no whole-object import.meta.env reads', () => {
  it('src/ reads env vars by explicit name only', () => {
    const offenders = walk(join(root, 'src'))
      .filter((p) => !ALLOW.has(p.slice(join(root, 'src').length + 1).replace(/\\/g, '/')))
      .flatMap((p) =>
        readFileSync(p, 'utf8')
          .split('\n')
          .map((l, i) => ({ l, i }))
          .filter(({ l }) => !/^\s*(\/\/|\*)/.test(l) && BARE.test(l))
          .map(({ i }) => `${p.slice(root.length + 1)}:${i + 1}`),
      );
    expect(offenders).toEqual([]);
  });

  it('envValidation (whole-object reader) stays out of the app', () => {
    const hits = walk(join(root, 'src')).filter((p) => /envValidation['"]/.test(readFileSync(p, 'utf8')));
    expect(hits).toEqual([]);
  });

  it('vite.config rewrites the dependency guard and registers the plugin first', () => {
    const cfg = readFileSync(join(root, 'vite.config.ts'), 'utf8');
    expect(cfg).toMatch(/BARE_ENV_MODE/);
    expect(cfg).toMatch(/plugins: \[\s*stripBareImportMetaEnv\(\),/);
  });
});
