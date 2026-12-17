/**
 * PR-047: the Dashboard's default goals used to ship with invented progress
 * numbers (e.g. "Focus Hours 22", "Inbox Zero 85%") that no data source fed.
 * Default goals now start at 0. Goals already saved to localStorage still
 * carry those seed values; this map lets the loader reset an untouched seed
 * back to 0 without touching progress the user actually entered.
 */
export const INVENTED_GOAL_SEEDS: Readonly<Record<string, number>> = {
  g2: 22, g3: 3, g4: 5, g5: 12, g6: 150, g7: 4, g8: 85, g10: 2, g11: 5, g12: 4,
};

export interface GoalProgressLike {
  id: string;
  progress: number;
  trend?: string;
}

/** Returns the goal with an untouched invented seed reset to 0 / stable. */
export function resetInventedGoalSeed<T extends GoalProgressLike>(goal: T): T {
  if (INVENTED_GOAL_SEEDS[goal.id] === goal.progress) {
    return { ...goal, progress: 0, trend: 'stable' };
  }
  return goal;
}
