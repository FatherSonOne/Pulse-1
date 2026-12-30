import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DEFAULT_VOTING_METHOD, parseVotingMethod, votePasses, votingMethodLabel, VOTING_METHODS } from '../votingMethod';

const root = resolve(__dirname, '../../..');
const read = (p: string) => readFileSync(resolve(root, p), 'utf8');

describe('votingMethod', () => {
  it('reads stored and template values', () => {
    expect(parseVotingMethod('consensus')).toBe('consensus');
    expect(parseVotingMethod(' Majority ')).toBe('majority');
    expect(parseVotingMethod('majority_vote')).toBe('majority');
    expect(parseVotingMethod('authority')).toBe('authority');
  });

  it('does not mistake a category for a voting method', () => {
    for (const category of ['general', 'technical', 'product', 'process', '', null, undefined, 3]) {
      expect(parseVotingMethod(category)).toBeUndefined();
    }
  });

  it('majority needs more than half', () => {
    expect(votePasses('majority', 2, 5)).toBe(false);
    expect(votePasses('majority', 3, 5)).toBe(true);
    expect(votePasses('majority', 1, 2)).toBe(false);
    expect(votePasses('majority', 2, 2)).toBe(true);
    expect(votePasses('majority', 1, 1)).toBe(true);
  });

  it('consensus and unanimous need everyone', () => {
    expect(votePasses('consensus', 1, 2)).toBe(false);
    expect(votePasses('consensus', 4, 5)).toBe(false);
    expect(votePasses('consensus', 5, 5)).toBe(true);
    expect(votePasses('unanimous', 4, 5)).toBe(false);
    expect(votePasses('unanimous', 5, 5)).toBe(true);
  });

  it('authority never closes by vote, and nothing closes with no voters', () => {
    expect(votePasses('authority', 5, 5)).toBe(false);
    expect(votePasses('majority', 0, 0)).toBe(false);
    expect(votePasses('consensus', 0, 0)).toBe(false);
  });

  it('has a label for every method', () => {
    for (const m of VOTING_METHODS) expect(votingMethodLabel(m).length).toBeGreaterThan(0);
  });
});

describe('PR-154 database rule and writers', () => {
  // Comment lines (the header and the undo notes) are not part of the rule.
  const sql = read('supabase/migrations/20261230000000_pr154_decision_voting_method.sql')
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');

  it('the column default matches the app default and allows the same values', () => {
    expect(sql).toContain(`voting_method text NOT NULL DEFAULT '${DEFAULT_VOTING_METHOD}'`);
    for (const m of VOTING_METHODS) expect(sql).toContain(`'${m}'`);
  });

  it('recounts changed votes and closes to decided, never approved', () => {
    expect(sql).toMatch(/AFTER INSERT OR UPDATE OF choice ON public\.decision_votes/);
    expect(sql).toMatch(/SET status = 'decided'/);
    expect(sql).not.toMatch(/SET status = 'approved'/);
  });

  it('counts only non-viewer workspace members and skips authority decisions', () => {
    expect(sql).toMatch(/m\.role <> 'viewer'/);
    expect(sql).toMatch(/IF v_method = 'authority' THEN\s+RETURN NEW;/);
    expect(sql).toMatch(/IF v_voters = 0 THEN\s+RETURN NEW;/);
  });

  it('the wizard and templates save the voting method', () => {
    expect(read('src/components/decisions/cockpit/create/wizardSubmit.ts')).toMatch(/voting_method:/);
    expect(read('src/components/decisions/cockpit/create/templateSubmit.ts')).toMatch(/voting_method:/);
    expect(read('src/services/decisionService.ts')).toMatch(/voting_method/);
  });
});
