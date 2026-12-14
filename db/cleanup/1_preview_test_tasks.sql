-- Test data cleanup, step 1 of 2: PREVIEW only (changes nothing).
-- Lists open tasks that look like test data, with the reason each one matched:
--   * the task's or its project's name says test / testing / dummy / sample / delete me / asdf;
--   * it was added by a test sign-in (an email with "test" in it);
--   * it's in a workflow project for a 2026 event (from now on only 2027 events get workflows; tasks you added by
--     hand for the rest of 2026 are not touched).
-- Check the list. If something real is on it, note its id and add it to the "keep" list in step 2.
-- One statement, so it runs as-is in the Supabase SQL editor.

WITH test_people AS (
  SELECT p.id FROM public.cc_people p JOIN auth.users u ON lower(u.email) = lower(p.email)
  WHERE u.email ILIKE '%test%'
),
candidates AS (
  SELECT t.id, t.title, pr.name AS project, t.due, t.status, t.created_at::date AS created,
    concat_ws('; ',
      CASE WHEN t.title ~* '\m(test|testing|dummy|sample|asdf|delete me)\M' THEN 'task name' END,
      CASE WHEN pr.name ~* '\m(test|testing|dummy|sample|asdf|delete me)\M' THEN 'project name' END,
      CASE WHEN t.created_by IN (SELECT id FROM test_people) THEN 'added by a test sign-in' END,
      CASE WHEN pr.source = 'workflow' AND (pr.event->>'start') < '2027-01-01'
           THEN 'workflow project for a 2026 event (only 2027 events get workflows)' END) AS why
  FROM public.cc_tasks t
  LEFT JOIN public.cc_projects pr ON pr.id = t.project_id
  WHERE NOT t.removed
)
SELECT id, title, project, due, status, created, why
FROM candidates WHERE why <> ''
ORDER BY project NULLS FIRST, due NULLS LAST, title;
