import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { INVENTED_GOAL_SEEDS, resetInventedGoalSeed } from '../dashboardGoalSeeds';

// PR-047: Dashboard default goals carried invented progress numbers.
const src = readFileSync(resolve(__dirname, '../Dashboard.tsx'), 'utf8');

describe('PR-047 dashboard goals', () => {
  it('default goals without a data source start at 0', () => {
    for (const id of Object.keys(INVENTED_GOAL_SEEDS)) {
      const line = src.split('\n').find((l) => l.includes(`{ id: '${id}',`));
      expect(line, `default goal ${id} present`).toBeTruthy();
      expect(line).toMatch(/progress: 0,/);
      expect(line).toMatch(/trend: 'stable'/);
    }
  });

  it('saved goals are passed through the seed reset', () => {
    expect(src).toMatch(/resetInventedGoalSeed\(validatedGoal\)/);
  });

  it('resets an untouched seed value but keeps real progress', () => {
    expect(resetInventedGoalSeed({ id: 'g8', progress: 85, trend: 'up' })).toEqual({ id: 'g8', progress: 0, trend: 'stable' });
    expect(resetInventedGoalSeed({ id: 'g8', progress: 40, trend: 'up' })).toEqual({ id: 'g8', progress: 40, trend: 'up' });
    expect(resetInventedGoalSeed({ id: 'g1', progress: 22 })).toEqual({ id: 'g1', progress: 22 });
  });
});
