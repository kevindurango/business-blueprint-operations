-- 15 Dec 2026 clean-up, in one go. Paste the whole file into the Supabase SQL editor and run it once.
-- One transaction: if anything fails, nothing is changed. Safe to run again.
--
-- 1. Overdue and past-event tasks are removed:
--      * every open task already past its due date;
--      * every open task in a workflow project for a 2026 event (past events and this week's),
--        EXCEPT the on-the-day tasks of this week's Workshop Wednesday (Wed 16 Dec 2026), which stay.
--    Not touched: done tasks (kept as history), 2027 event projects, and tasks not yet due outside 2026 events.
--    "Remove" is the app's normal remove: the tasks disappear from every list but stay in the database, marked
--    "Clean-up 15 Dec 2026". Undo: db/20261215_cleanup_undo.sql brings back exactly these.
-- 2. "Update the TeamBrain database with this session's details" is taken out of every workflow (its links and
--    role too), and the open tasks already made from it are removed (same mark, so the undo brings them back; the
--    workflow step itself is restored from Setup › Workflows › history if ever needed).
-- 3. cc_workflow_tiers(): which tier each workflow's events are (small / medium / big / plat), so the team's
--    "My projects" can show big events and special projects only.

BEGIN;

-- ---------- 1. Overdue and past events ----------
WITH keep AS (
  -- This week's Workshop Wednesday: its on-the-day tasks stay.
  SELECT t.id FROM public.cc_tasks t
  WHERE t.project_id = 'wf-ww-month-2026-12'
    AND t.due_rule->>'session' = '2026-12-16' AND t.due_rule->>'k' = 'day'
),
targets AS (
  SELECT t.id FROM public.cc_tasks t
  LEFT JOIN public.cc_projects p ON p.id = t.project_id
  WHERE NOT t.removed AND t.status <> 'done' AND t.id NOT IN (SELECT id FROM keep)
    AND (t.due < current_date
         OR (p.source = 'workflow' AND coalesce(p.event->>'end', p.event->>'start') < '2027-01-01'))
)
UPDATE public.cc_tasks t
SET removed = true, removed_at = now(), removed_by = 'Clean-up 15 Dec 2026'
FROM targets x WHERE t.id = x.id;

-- Tasks with steps whose steps are now all gone go too (they'd show with nothing in them).
UPDATE public.cc_tasks m
SET removed = true, removed_at = now(), removed_by = 'Clean-up 15 Dec 2026'
WHERE NOT m.removed AND m.status <> 'done'
  AND EXISTS (SELECT 1 FROM public.cc_tasks s WHERE s.parent_id = m.id)
  AND NOT EXISTS (SELECT 1 FROM public.cc_tasks s WHERE s.parent_id = m.id AND NOT s.removed);

-- ---------- 2. "Update the TeamBrain database …" out of every workflow ----------
UPDATE public.cc_settings s
SET value = jsonb_set(s.value, '{WF}', (
      SELECT jsonb_object_agg(w.key,
        CASE WHEN NOT EXISTS (
               SELECT 1 FROM jsonb_array_elements(w.value->'stages') sg, jsonb_array_elements(sg->'steps') st
               WHERE st->>'t' ILIKE 'Update the TeamBrain database%')
             THEN w.value
             ELSE jsonb_set(w.value, '{rev}', to_jsonb(coalesce((w.value->>'rev')::int, 0) + 1))
               -- an approval for automatic tasks stays approved (this change was asked for)
               || CASE WHEN w.value ? 'auto' THEN jsonb_build_object('auto', (w.value->'auto')
                       || jsonb_build_object('rev', coalesce((w.value->>'rev')::int, 0) + 1)) ELSE '{}'::jsonb END
               || jsonb_build_object('stages', (
               SELECT jsonb_agg(jsonb_set(sg, '{steps}', coalesce((
                 SELECT jsonb_agg(
                          -- steps that waited for it no longer do
                          CASE WHEN st ? 'after'
                               THEN jsonb_set(st, '{after}', coalesce((
                                      SELECT jsonb_agg(a) FROM jsonb_array_elements_text(st->'after') a
                                      WHERE a NOT IN (
                                        SELECT x->>'id' FROM jsonb_array_elements(w.value->'stages') g2,
                                               jsonb_array_elements(g2->'steps') x
                                        WHERE x->>'t' ILIKE 'Update the TeamBrain database%')), '[]'))
                               ELSE st END ORDER BY o)
                 FROM jsonb_array_elements(sg->'steps') WITH ORDINALITY e(st, o)
                 WHERE st->>'t' NOT ILIKE 'Update the TeamBrain database%'), '[]')) ORDER BY so)
               FROM jsonb_array_elements(w.value->'stages') WITH ORDINALITY g(sg, so)))
        END)
      FROM jsonb_each(s.value->'WF') w)),
    updated_at = now()
WHERE s.key = 'eventref'
  AND EXISTS (SELECT 1 FROM jsonb_each(s.value->'WF') w, jsonb_array_elements(w.value->'stages') sg,
                   jsonb_array_elements(sg->'steps') st
              WHERE st->>'t' ILIKE 'Update the TeamBrain database%');

-- Its role links (steps that no longer exist).
DELETE FROM public.cc_step_roles r
WHERE NOT EXISTS (
  SELECT 1 FROM public.cc_settings s, jsonb_array_elements(s.value->'WF'->r.workflow->'stages') sg,
         jsonb_array_elements(sg->'steps') st
  WHERE s.key = 'eventref' AND st->>'id' = r.step_id)
  AND r.step_id IN ('WS02');

-- Tasks already made from it.
UPDATE public.cc_tasks
SET removed = true, removed_at = now(), removed_by = 'Clean-up 15 Dec 2026'
WHERE NOT removed AND status <> 'done' AND title ILIKE 'Update the TeamBrain database%';

-- ---------- 3. Workflow tiers (read by the team's My projects) ----------
CREATE OR REPLACE FUNCTION public.cc_workflow_tiers() RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  -- workflow id → the tiers of the event types using it (an admin's tier override wins).
  SELECT coalesce(jsonb_object_agg(wf, tiers), '{}')
  FROM (
    SELECT e->>'wf' AS wf,
           jsonb_agg(DISTINCT coalesce(t.value->'tiers'->>(e->>'id'), e->>'tier')) AS tiers
    FROM public.cc_settings r
    CROSS JOIN LATERAL jsonb_array_elements(r.value->'ETYPES') e
    LEFT JOIN public.cc_settings t ON t.key = 'eventtypes'
    WHERE r.key = 'eventref' AND e->>'wf' IS NOT NULL
    GROUP BY e->>'wf') x
  WHERE public.cc_can_view();
$$;
REVOKE ALL ON FUNCTION public.cc_workflow_tiers() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cc_workflow_tiers() TO authenticated;

COMMIT;

-- Check
SELECT 'Tasks removed by this clean-up' AS item, count(*)::text AS result
  FROM public.cc_tasks WHERE removed_by = 'Clean-up 15 Dec 2026'
UNION ALL SELECT 'Workshop Wednesday 16 Dec tasks kept',
       coalesce(string_agg(title, '; '), 'none') FROM public.cc_tasks
  WHERE project_id = 'wf-ww-month-2026-12' AND due_rule->>'session' = '2026-12-16' AND NOT removed
UNION ALL SELECT 'Overdue open tasks left', count(*)::text FROM public.cc_tasks
  WHERE NOT removed AND status <> 'done' AND due < current_date
UNION ALL SELECT 'Workflows still with the TeamBrain step', count(*)::text
  FROM public.cc_settings s, jsonb_each(s.value->'WF') w, jsonb_array_elements(w.value->'stages') sg,
       jsonb_array_elements(sg->'steps') st
  WHERE s.key = 'eventref' AND st->>'t' ILIKE 'Update the TeamBrain database%';
