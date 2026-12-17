// PR-020: the Dashboard's "Awaiting your reply" rows set
// sessionStorage.pulse_focus_thread = <threads.id> before switching to
// Messages. Once the thread list has loaded, this drains the sentinel and
// returns the id if that thread exists (null otherwise). While threads are
// still loading the sentinel is left in place.

type FocusStorage = Pick<Storage, 'getItem' | 'removeItem'>;

export const THREAD_FOCUS_KEY = 'pulse_focus_thread';

export function takeFocusThread(
  storage: FocusStorage,
  threads: ReadonlyArray<{ id: string }>,
  isLoading: boolean
): string | null {
  if (isLoading) return null;
  try {
    const id = storage.getItem(THREAD_FOCUS_KEY);
    if (!id) return null;
    storage.removeItem(THREAD_FOCUS_KEY);
    return threads.some((t) => t.id === id) ? id : null;
  } catch {
    return null;
  }
}
