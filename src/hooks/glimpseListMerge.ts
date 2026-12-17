// PR-115: once Glimpse's tables are in the realtime publication, the same row
// can arrive twice (the realtime event plus a refresh that already loaded it).
// These helpers add a row only when its id is not in the list yet.

export const prependIfNew = <T extends { id: string }>(list: T[], item: T): T[] =>
  list.some((existing) => existing.id === item.id) ? list : [item, ...list];

export const appendIfNew = <T extends { id: string }>(list: T[], item: T): T[] =>
  list.some((existing) => existing.id === item.id) ? list : [...list, item];
