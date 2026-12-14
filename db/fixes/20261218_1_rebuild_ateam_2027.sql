-- Rebuild ALL 2027 A-Team projects (January to December) from the current A-Team workflow.
--
-- STEP 1 of 2. Run this in the Supabase SQL editor, then open the Command Centre as an admin:
-- the automatic sync recreates the 12 monthly A-Team projects from the workflow as it is now.
-- (It also re-approves the A-Team workflow for automatic tasks at its current version.)
-- Then run 20261218_2_check_ateam_january.sql.
--
-- Safety: nothing is deleted if ANY task in these 12 projects has been started (any status other
-- than "not started"), has evidence, has a note, or has any history a person made (an edit, a due
-- change, a status change…), or if any of the projects has a note. The script stops with an error naming what it found, and changes nothing.
-- Safe to run again: once the projects are gone it does nothing.

DO $$
DECLARE
  ids text[] := ARRAY(SELECT 'wf-ateam-month-2027-' || lpad(m::text, 2, '0') FROM generate_series(1, 12) m);
  keys text[] := ARRAY(SELECT 'ateam-month-2027-' || lpad(m::text, 2, '0') FROM generate_series(1, 12) m);
  task_ids text[];
  problems text;
  n_tasks int; n_projects int;
BEGIN
  SELECT coalesce(array_agg(id), '{}') INTO task_ids FROM cc_tasks WHERE project_id = ANY(ids);

  -- 1. Safety check (January first, then the other months).
  SELECT string_agg(line, E'\n' ORDER BY line) INTO problems FROM (
    SELECT 'In progress / not "not started" (' || status || '): ' || id AS line
      FROM cc_tasks WHERE id = ANY(task_ids) AND status <> 'not_started' AND NOT removed
    UNION ALL
    SELECT 'Has evidence: ' || id FROM cc_tasks WHERE id = ANY(task_ids) AND coalesce(evidence, '') <> ''
    UNION ALL
    SELECT DISTINCT 'Has evidence: ' || task_id FROM cc_task_evidence WHERE task_id = ANY(task_ids)
    UNION ALL
    SELECT DISTINCT 'Has a note: ' || coalesce(task_id, project_id) FROM cc_notes
      WHERE task_id = ANY(task_ids) OR project_id = ANY(ids)
    UNION ALL
    -- Task / project history: anything that isn't one of the app's automatic messages counts as
    -- someone having worked on it (progress notes, evidence, edits, due changes, status changes…).
    SELECT DISTINCT 'Has history from a person ("' || left(text, 60) || '"): ' || coalesce(task_id, project_id)
      FROM cc_activity
      WHERE (task_id = ANY(task_ids) OR project_id = ANY(ids))
        AND NOT (by_user IS NULL AND by_label = 'Command Centre')       -- database triggers / SQL
        AND text NOT LIKE 'Created from the %workflow%'
        AND text NOT LIKE 'Due brought forward from %'
        AND text NOT LIKE 'Event moved: due date recalculated%'
        AND text NOT LIKE 'Cancelled: %'
        AND text NOT LIKE 'Calendar event cancelled%'
        AND text NOT LIKE 'Now active: %'
        AND text NOT LIKE 'Locked again: %'
        AND text NOT LIKE 'Waiting again for a previous step%'
        AND text NOT LIKE 'Reopened: a step was reopened or added%'
        AND text NOT LIKE 'Done: every step is complete%'
        AND text NOT LIKE 'In progress: work on the steps has started%'
        AND text NOT LIKE 'Added as step %'
  ) x;
  IF problems IS NOT NULL THEN
    RAISE EXCEPTION E'A-Team rebuild stopped, nothing was changed. These tasks have work on them:\n%', problems;
  END IF;

  -- 2. Delete the 12 projects and everything in them.
  DELETE FROM cc_task_deps WHERE task_id = ANY(task_ids) OR depends_on = ANY(task_ids);
  DELETE FROM cc_task_gates WHERE task_id = ANY(task_ids);
  DELETE FROM cc_activity WHERE task_id = ANY(task_ids) OR project_id = ANY(ids);
  DELETE FROM cc_tasks WHERE id = ANY(task_ids);
  GET DIAGNOSTICS n_tasks = ROW_COUNT;
  DELETE FROM cc_event_drafts WHERE key = ANY(keys) OR project_id = ANY(ids);
  DELETE FROM cc_projects WHERE id = ANY(ids);   -- milestones, gates and notes go with them
  GET DIAGNOSTICS n_projects = ROW_COUNT;

  -- 3. Approve the A-Team workflow's CURRENT version for automatic tasks. Editing a workflow marks its
  --    approval "Changed since approval", and the Command Centre then only rebuilds months whose
  --    workflow version is approved. Without this the months would wait in "To approve" instead.
  UPDATE cc_settings
  SET value = jsonb_set(value, '{WF,ateam,auto}', jsonb_build_object(
        'rev', coalesce(value->'WF'->'ateam'->'rev', '1'::jsonb),
        'at', now(),
        'by', 'A-Team 2027 rebuild (Dec 2026)'))
  WHERE key = 'eventref' AND value->'WF' ? 'ateam';

  RAISE NOTICE 'A-Team 2027: removed % projects and % tasks. Open the Command Centre to rebuild them.', n_projects, n_tasks;
END $$;

-- The A-Team workflow the rebuild will use: its version must equal "approved_version", the
-- website step should show Jerson's role and the reminder step should say "first" (once a month).
SELECT w->>'rev' AS workflow_version, w->'auto'->>'rev' AS approved_version,
       (SELECT role_id FROM cc_step_roles WHERE workflow = 'ateam' AND step_id = 'AT01') AS website_step_role,
       (SELECT s->'when'->>'k' FROM jsonb_array_elements(w->'stages') st, jsonb_array_elements(st->'steps') s
         WHERE s->>'id' = 'AT04') AS reminder_timing
FROM (SELECT value->'WF'->'ateam' AS w FROM cc_settings WHERE key = 'eventref') x;

-- What is left (0 rows = ready for the rebuild; 12 rows after opening the Command Centre).
SELECT p.id, p.name, (SELECT count(*) FROM cc_tasks t WHERE t.project_id = p.id) AS tasks
FROM cc_projects p WHERE p.id LIKE 'wf-ateam-month-2027-%' ORDER BY p.id;
