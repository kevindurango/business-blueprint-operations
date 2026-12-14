-- Test data cleanup, step 2 of 2: REMOVE the tasks step 1 listed (the same rules), except any ids in "keep".
-- Removing is the app's normal "Remove": the tasks disappear from every list but stay in the database, and each one
-- is marked "Test data cleanup" with today's time, so step 3 (undo) can bring back exactly these.
-- Edit the keep list first if step 1 showed a real task, e.g. ARRAY['task-id-1', 'task-id-2'].
-- One statement, so it runs as-is in the Supabase SQL editor.

WITH keep AS (SELECT unnest(ARRAY[]::text[]) AS id),
test_people AS (
  SELECT p.id FROM public.cc_people p JOIN auth.users u ON lower(u.email) = lower(p.email)
  WHERE u.email ILIKE '%test%'
),
targets AS (
  SELECT t.id
  FROM public.cc_tasks t
  LEFT JOIN public.cc_projects pr ON pr.id = t.project_id
  WHERE NOT t.removed AND t.id NOT IN (SELECT id FROM keep)
    AND (t.title ~* '\m(test|testing|dummy|sample|asdf|delete me)\M'
      OR pr.name ~* '\m(test|testing|dummy|sample|asdf|delete me)\M'
      OR t.created_by IN (SELECT id FROM test_people)
      OR (pr.source = 'workflow' AND (pr.event->>'start') < '2027-01-01'))
),
removed AS (
  UPDATE public.cc_tasks t
  SET removed = true, removed_at = now(), removed_by = 'Test data cleanup'
  FROM targets x WHERE t.id = x.id
  RETURNING t.id, t.title
)
SELECT count(*) AS tasks_removed FROM removed;
