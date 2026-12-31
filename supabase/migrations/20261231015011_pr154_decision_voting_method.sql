-- PR-154 + PR-080: decisions close by their voting method, and a passed vote is "decided".
--
-- Before: check_decision_threshold() fired AFTER INSERT only, compared approve votes with
-- decisions.threshold (always 1) and set status 'approved', a status no screen knows.
-- So every decision closed on its first approve, whatever its method, and a changed vote
-- (castVote upserts) was never recounted.
--
-- Decided by Frankie 2026-12-30:
--   consensus / unanimous = every voting member approves
--   majority              = more than half of voting members approve
--   authority             = never closes by vote (the owner decides)
--   approved and decided are one state: 'decided'
-- Voting members = workspace_members of the decision's workspace whose role is not 'viewer'.
--
-- Additive and idempotent. Undo notes are at the end of this file.

-- 1. Where the voting method lives. decision_type stays the category it always was.
ALTER TABLE public.decisions
  ADD COLUMN IF NOT EXISTS voting_method text NOT NULL DEFAULT 'majority';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'decisions_voting_method_check'
      AND conrelid = 'public.decisions'::regclass
  ) THEN
    ALTER TABLE public.decisions
      ADD CONSTRAINT decisions_voting_method_check
      CHECK (voting_method IN ('consensus', 'majority', 'unanimous', 'authority'));
  END IF;
END $$;

-- The wizard used to write the method into decision_type. Copy it across (decision_type is left as is).
UPDATE public.decisions
SET voting_method = decision_type
WHERE decision_type IN ('consensus', 'majority', 'unanimous', 'authority')
  AND voting_method <> decision_type;

-- 2. The closing rule.
CREATE OR REPLACE FUNCTION public.check_decision_threshold()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_workspace uuid;
  v_status text;
  v_method text;
  v_voters integer;
  v_approvals integer;
  v_passed boolean := false;
BEGIN
  SELECT workspace_id, status, voting_method
    INTO v_workspace, v_status, v_method
  FROM decisions
  WHERE id = NEW.decision_id
  FOR UPDATE;

  -- Only an open decision can be closed by a vote.
  IF NOT FOUND OR v_status NOT IN ('open', 'proposed', 'voting') THEN
    RETURN NEW;
  END IF;

  -- The owner decides these by hand.
  IF v_method = 'authority' THEN
    RETURN NEW;
  END IF;

  SELECT count(*) INTO v_voters
  FROM workspace_members m
  WHERE m.workspace_id = v_workspace
    AND m.role <> 'viewer';

  -- No known voters (no workspace, or an empty one): never close automatically.
  IF v_voters = 0 THEN
    RETURN NEW;
  END IF;

  -- Count approvals from current voting members only. decision_votes.user_id is text.
  SELECT count(*) INTO v_approvals
  FROM decision_votes dv
  JOIN workspace_members m
    ON m.user_id::text = dv.user_id
   AND m.workspace_id = v_workspace
   AND m.role <> 'viewer'
  WHERE dv.decision_id = NEW.decision_id
    AND dv.choice = 'approve';

  IF v_method IN ('consensus', 'unanimous') THEN
    v_passed := v_approvals >= v_voters;
  ELSE
    v_passed := v_approvals * 2 > v_voters;
  END IF;

  IF v_passed THEN
    UPDATE decisions
    SET status = 'decided',
        resolved_at = now(),
        decided_at = now(),
        consensus_reached = true,
        consensus_reached_at = now(),
        updated_at = now()
    WHERE id = NEW.decision_id;
  END IF;

  RETURN NEW;
END;
$function$;

-- A changed vote is an UPDATE (castVote upserts), so recount on both.
DROP TRIGGER IF EXISTS decision_vote_trigger ON public.decision_votes;
CREATE TRIGGER decision_vote_trigger
  AFTER INSERT OR UPDATE OF choice ON public.decision_votes
  FOR EACH ROW EXECUTE FUNCTION public.check_decision_threshold();

-- 3. One closed state. Rows the old rule left in 'approved' become 'decided'; each is marked so it can be undone.
UPDATE public.decisions
SET status = 'decided',
    decided_at = COALESCE(decided_at, resolved_at, updated_at),
    metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('pr080_was_approved', true)
WHERE status = 'approved';

-- Undo:
--   UPDATE public.decisions SET status = 'approved', metadata = metadata - 'pr080_was_approved'
--     WHERE metadata ? 'pr080_was_approved';
--   then restore the previous function body and AFTER INSERT trigger (see the header), and
--   ALTER TABLE public.decisions DROP CONSTRAINT decisions_voting_method_check, DROP COLUMN voting_method;
