-- Monthly event projects (Workshop Wednesday, Weekly Live Events / AI Friday, Dale Direct, A-Team): task titles
-- that said "this month's" / "the month" now name the project's month, because that work happens the month
-- before (e.g. "Add the month's sessions to the BB Members events page", due 16 Dec for January, becomes
-- "Add January's sessions to the BB Members events page"). The app names the month on new tasks by itself.
-- Done tasks are left as they were. Safe to run again. One statement.
WITH m AS (
  SELECT p.id, to_char(to_date(substring(p.id FROM '-month-(\d{4}-\d{2})$') || '-01', 'YYYY-MM-DD'), 'FMMonth') AS name
  FROM public.cc_projects p
  WHERE p.id ~ '-month-\d{4}-\d{2}$'
)
UPDATE public.cc_tasks t
SET title = regexp_replace(regexp_replace(t.title, '\m(this|the) month''s\M', m.name || '''s', 'gi'),
                           '\m(this|the) month\M', m.name, 'gi'),
    updated_by = 'Command Centre'
FROM m
WHERE t.project_id = m.id AND t.status <> 'done' AND t.title ~* '\m(this|the) month(''s)?\M'
RETURNING t.title;
