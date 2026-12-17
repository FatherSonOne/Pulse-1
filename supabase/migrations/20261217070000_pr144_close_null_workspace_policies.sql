-- ============================================================
-- PR-144 (platform review): close the "workspace_id IS NULL" branch.
--
-- The rls_lockdown pass (20260226000001) and the D&T team fix
-- (20260616000003) wrote policies of the form
--     workspace_id IS NULL OR user_has_workspace_access(workspace_id)
-- On a row with no workspace the first branch is TRUE, so anyone, signed in
-- or not (anon holds full grants), can read, edit and delete it. The same
-- file already calls this shape a data-exposure bug for channel_id.
--
-- Live 2026-12-17: 0 rows with a NULL workspace in extracted_tasks (33 rows),
-- outcome_blockers, workspace_outcomes, crm_integrations and decisions, so no
-- current row changes visibility. Every client insert into extracted_tasks
-- goes through taskService.createTask (workspace_id required) and the
-- Entomate RPC only inserts for an existing workspace.
--
-- Changes:
--   * extracted_tasks, outcome_blockers, workspace_outcomes, crm_integrations:
--     same policies, IS NULL branch removed.
--   * task_dependencies, decision_tasks, decision_votes: same policies, the
--     parent's IS NULL branch removed.
--   * task_dependencies: drop "Allow inserting dependencies" (WITH CHECK true,
--     lets anyone insert; task_dependencies_workspace_insert covers real use).
--   * extracted_tasks.workspace_id SET NOT NULL.
--   * REVOKE ALL from anon on these seven tables (no signed-out code path).
-- ROLLBACK: re-run the policy bodies from 20260226000001 / 20260616000003,
--   ALTER TABLE public.extracted_tasks ALTER COLUMN workspace_id DROP NOT NULL,
--   GRANT ALL ON <table> TO anon.
-- ============================================================

-- extracted_tasks
DROP POLICY IF EXISTS extracted_tasks_workspace_select ON public.extracted_tasks;
DROP POLICY IF EXISTS extracted_tasks_workspace_insert ON public.extracted_tasks;
DROP POLICY IF EXISTS extracted_tasks_workspace_update ON public.extracted_tasks;
DROP POLICY IF EXISTS extracted_tasks_workspace_delete ON public.extracted_tasks;
CREATE POLICY extracted_tasks_workspace_select ON public.extracted_tasks
  FOR SELECT USING (public.user_has_workspace_access(workspace_id));
CREATE POLICY extracted_tasks_workspace_insert ON public.extracted_tasks
  FOR INSERT WITH CHECK (public.user_has_workspace_access(workspace_id));
CREATE POLICY extracted_tasks_workspace_update ON public.extracted_tasks
  FOR UPDATE USING (public.user_has_workspace_access(workspace_id))
  WITH CHECK (public.user_has_workspace_access(workspace_id));
CREATE POLICY extracted_tasks_workspace_delete ON public.extracted_tasks
  FOR DELETE USING (public.user_has_workspace_access(workspace_id));
ALTER TABLE public.extracted_tasks ALTER COLUMN workspace_id SET NOT NULL;

-- outcome_blockers
DROP POLICY IF EXISTS outcome_blockers_workspace_select ON public.outcome_blockers;
DROP POLICY IF EXISTS outcome_blockers_workspace_insert ON public.outcome_blockers;
DROP POLICY IF EXISTS outcome_blockers_workspace_update ON public.outcome_blockers;
DROP POLICY IF EXISTS outcome_blockers_workspace_delete ON public.outcome_blockers;
CREATE POLICY outcome_blockers_workspace_select ON public.outcome_blockers
  FOR SELECT USING (public.user_has_workspace_access(workspace_id));
CREATE POLICY outcome_blockers_workspace_insert ON public.outcome_blockers
  FOR INSERT WITH CHECK (public.user_has_workspace_access(workspace_id) AND reported_by = auth.uid()::text);
CREATE POLICY outcome_blockers_workspace_update ON public.outcome_blockers
  FOR UPDATE USING (public.user_has_workspace_access(workspace_id))
  WITH CHECK (public.user_has_workspace_access(workspace_id));
CREATE POLICY outcome_blockers_workspace_delete ON public.outcome_blockers
  FOR DELETE USING (public.user_has_workspace_access(workspace_id));

-- workspace_outcomes
DROP POLICY IF EXISTS workspace_outcomes_workspace_select ON public.workspace_outcomes;
DROP POLICY IF EXISTS workspace_outcomes_workspace_insert ON public.workspace_outcomes;
DROP POLICY IF EXISTS workspace_outcomes_workspace_update ON public.workspace_outcomes;
DROP POLICY IF EXISTS workspace_outcomes_workspace_delete ON public.workspace_outcomes;
CREATE POLICY workspace_outcomes_workspace_select ON public.workspace_outcomes
  FOR SELECT USING (public.user_has_workspace_access(workspace_id));
CREATE POLICY workspace_outcomes_workspace_insert ON public.workspace_outcomes
  FOR INSERT WITH CHECK (public.user_has_workspace_access(workspace_id));
CREATE POLICY workspace_outcomes_workspace_update ON public.workspace_outcomes
  FOR UPDATE USING (public.user_has_workspace_access(workspace_id))
  WITH CHECK (public.user_has_workspace_access(workspace_id));
CREATE POLICY workspace_outcomes_workspace_delete ON public.workspace_outcomes
  FOR DELETE USING (public.user_has_workspace_access(workspace_id));

-- crm_integrations (workspace-wide token visibility itself is PR-150)
DROP POLICY IF EXISTS crm_integrations_workspace_all ON public.crm_integrations;
CREATE POLICY crm_integrations_workspace_all ON public.crm_integrations
  FOR ALL USING (public.user_has_workspace_access(workspace_id))
  WITH CHECK (public.user_has_workspace_access(workspace_id));

-- task_dependencies
DROP POLICY IF EXISTS "Allow inserting dependencies" ON public.task_dependencies;
DROP POLICY IF EXISTS task_dependencies_workspace_select ON public.task_dependencies;
DROP POLICY IF EXISTS task_dependencies_workspace_insert ON public.task_dependencies;
DROP POLICY IF EXISTS task_dependencies_workspace_delete ON public.task_dependencies;
CREATE POLICY task_dependencies_workspace_select ON public.task_dependencies
  FOR SELECT USING (EXISTS (SELECT 1 FROM public.extracted_tasks et
    WHERE et.id = task_dependencies.task_id AND public.user_has_workspace_access(et.workspace_id)));
CREATE POLICY task_dependencies_workspace_insert ON public.task_dependencies
  FOR INSERT WITH CHECK (EXISTS (SELECT 1 FROM public.extracted_tasks et
    WHERE et.id = task_dependencies.task_id AND public.user_has_workspace_access(et.workspace_id)));
CREATE POLICY task_dependencies_workspace_delete ON public.task_dependencies
  FOR DELETE USING (EXISTS (SELECT 1 FROM public.extracted_tasks et
    WHERE et.id = task_dependencies.task_id AND public.user_has_workspace_access(et.workspace_id)));

-- decision_tasks
DROP POLICY IF EXISTS decision_tasks_select ON public.decision_tasks;
DROP POLICY IF EXISTS decision_tasks_insert ON public.decision_tasks;
CREATE POLICY decision_tasks_select ON public.decision_tasks
  FOR SELECT USING (EXISTS (SELECT 1 FROM public.decisions d
    WHERE d.id = decision_tasks.decision_id AND public.user_has_workspace_access(d.workspace_id)));
CREATE POLICY decision_tasks_insert ON public.decision_tasks
  FOR INSERT WITH CHECK (EXISTS (SELECT 1 FROM public.decisions d
    WHERE d.id = decision_tasks.decision_id AND public.user_has_workspace_access(d.workspace_id)));

-- decision_votes (owner can always see their own vote)
DROP POLICY IF EXISTS decision_votes_workspace_select ON public.decision_votes;
CREATE POLICY decision_votes_workspace_select ON public.decision_votes
  FOR SELECT USING (user_id = auth.uid()::text OR EXISTS (SELECT 1 FROM public.decisions d
    WHERE d.id = decision_votes.decision_id AND public.user_has_workspace_access(d.workspace_id)));

-- No signed-out code path reads or writes these tables.
REVOKE ALL ON public.extracted_tasks, public.task_dependencies, public.outcome_blockers,
  public.workspace_outcomes, public.crm_integrations, public.decision_tasks,
  public.decision_votes FROM anon;
