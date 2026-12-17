/**
 * PR-049: bulk delete in the decisions cockpit ran at once, with no
 * confirmation and no undo. It now hides the tasks, shows an Undo toast for
 * BULK_DELETE_UNDO_MS, and only then deletes them (the Calendar pattern).
 */
export const BULK_DELETE_UNDO_MS = 6000;

/** Put removed items back in the positions they had in `order`. */
export function restoreInOrder<T extends { id: string }>(
  current: readonly T[],
  removed: readonly T[],
  order: readonly string[],
): T[] {
  const present = new Set(current.map((t) => t.id));
  const merged = [...current, ...removed.filter((t) => !present.has(t.id))];
  const rank = new Map(order.map((id, i) => [id, i] as const));
  const at = (t: T) => rank.get(t.id) ?? Number.MAX_SAFE_INTEGER;
  return merged
    .map((t, i) => ({ t, i }))
    .sort((a, b) => at(a.t) - at(b.t) || a.i - b.i)
    .map(({ t }) => t);
}

/** Ids whose delete call reported failure (deleteTask resolves false). */
export function failedIds(ids: readonly string[], results: readonly boolean[]): string[] {
  return ids.filter((_, i) => results[i] !== true);
}
