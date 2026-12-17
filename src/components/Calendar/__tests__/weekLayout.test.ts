import { describe, expect, it } from 'vitest';
import { layoutDayEvents } from '../weekLayout';

const t = (h: number, m = 0) => new Date(2026, 11, 17, h, m);
const ev = (id: string, s: Date, e: Date) => ({ id, start: s, end: e });

describe('layoutDayEvents', () => {
  it('gives a lone event the full width', () => {
    expect(layoutDayEvents([ev('a', t(9), t(10))]).get('a')).toEqual({ col: 0, cols: 1 });
  });

  it('places two overlapping events side by side', () => {
    const m = layoutDayEvents([ev('a', t(10), t(11)), ev('b', t(10, 30), t(11, 15))]);
    expect(m.get('a')).toEqual({ col: 0, cols: 2 });
    expect(m.get('b')).toEqual({ col: 1, cols: 2 });
  });

  it('reuses a freed column inside one cluster', () => {
    const m = layoutDayEvents([
      ev('long', t(9), t(12)),
      ev('x', t(9), t(10)),
      ev('y', t(10), t(11)),
    ]);
    expect(m.get('long')).toEqual({ col: 0, cols: 2 });
    expect(m.get('x')).toEqual({ col: 1, cols: 2 });
    expect(m.get('y')).toEqual({ col: 1, cols: 2 });
  });

  it('starts a new cluster after a gap, and touching events do not overlap', () => {
    const m = layoutDayEvents([
      ev('a', t(9), t(10)), ev('b', t(9, 30), t(10)),
      ev('c', t(10), t(11)),
    ]);
    expect(m.get('a')!.cols).toBe(2);
    expect(m.get('c')).toEqual({ col: 0, cols: 1 });
  });
});
