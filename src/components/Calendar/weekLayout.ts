/**
 * weekLayout.ts — side-by-side placement for overlapping timed events in one
 * day column (week view). Events that overlap form a cluster; each event in a
 * cluster gets the first free column, and every event in the cluster is drawn
 * at 1 / cols of the column width.
 */
export interface LayoutInput {
  id: string;
  start: Date;
  end: Date;
}

export interface LaneSlot {
  col: number;
  cols: number;
}

/** Minimum visual length, so 0-minute events still occupy a slot. */
const MIN_MS = 15 * 60 * 1000;

export function layoutDayEvents(events: LayoutInput[]): Map<string, LaneSlot> {
  const out = new Map<string, LaneSlot>();
  const sorted = [...events].sort(
    (a, b) => a.start.getTime() - b.start.getTime() || b.end.getTime() - a.end.getTime(),
  );
  const endOf = (e: LayoutInput) => Math.max(e.end.getTime(), e.start.getTime() + MIN_MS);

  let cluster: { ev: LayoutInput; col: number }[] = [];
  let colEnds: number[] = [];
  let clusterEnd = -Infinity;

  const flush = () => {
    const cols = Math.max(1, colEnds.length);
    cluster.forEach(({ ev, col }) => out.set(ev.id, { col, cols }));
    cluster = [];
    colEnds = [];
    clusterEnd = -Infinity;
  };

  for (const ev of sorted) {
    const s = ev.start.getTime();
    if (cluster.length > 0 && s >= clusterEnd) flush();
    let col = colEnds.findIndex(end => end <= s);
    if (col === -1) { col = colEnds.length; colEnds.push(endOf(ev)); }
    else colEnds[col] = endOf(ev);
    cluster.push({ ev, col });
    clusterEnd = Math.max(clusterEnd, endOf(ev));
  }
  flush();
  return out;
}
