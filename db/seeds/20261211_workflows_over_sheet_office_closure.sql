-- 1. Workflows win over the old sheet reference: the "⚠ Sheet R51 says 60 days out" style notes that compared
--    each workflow step with the events sheet are removed from the workflows, and from the open tasks already
--    created from them. The workflows (as edited in Events & workflows › Workflows) are the source of truth.
-- 2. Office closed over Christmas: 22 December 2026 to 4 January 2027 (shown like the 2027 closure, a dark grey
--    half day on the Master and Team calendars). No workflow task is due, or starts, while the office is closed:
--    the app moves it to the last working day before the closure.
-- Run once in Supabase → SQL Editor. Safe to run again.

BEGIN;

-- 1a. Strip the sheet notes ("flag") from every workflow step.
UPDATE public.cc_settings c
SET value = jsonb_set(c.value, '{WF}', (
  SELECT jsonb_object_agg(w.key,
           jsonb_set(w.value, '{stages}', (
             SELECT coalesce(jsonb_agg(
                      jsonb_set(sg, '{steps}', (SELECT coalesce(jsonb_agg(st - 'flag'), '[]'::jsonb)
                                                FROM jsonb_array_elements(sg->'steps') st))), '[]'::jsonb)
             FROM jsonb_array_elements(w.value->'stages') sg)) - 'sheetOnly')
  FROM jsonb_each(c.value->'WF') w))
WHERE c.key = 'eventref';

-- 1b. And from tasks already created from the workflows.
UPDATE public.cc_tasks SET source_flag = NULL WHERE source_flag IS NOT NULL;

-- 2. Office closure, 22 Dec 2026 – 4 Jan 2027.
SELECT set_config('app.team_write', 'allowed', true);
INSERT INTO public.custom_events (id, series_id, title, date, end_date, time, location, category, description,
                                  show_in, team_kind, person_name, short, revision)
VALUES ('office-closed-2026-12', 'office-closed-2026-12', 'Office closed', '2026-12-22', '2027-01-04', 'All days', '',
        'teamaway', 'Office closed over Christmas and New Year.', ARRAY[]::text[], 'travel', 'Office closed',
        'OFFICE CLOSED', 1)
ON CONFLICT (id) DO UPDATE SET date = EXCLUDED.date, end_date = EXCLUDED.end_date, title = EXCLUDED.title,
  description = EXCLUDED.description;

COMMIT;

-- Check: expect 0 steps with a sheet note, 0 tasks with one, and the closure
SELECT (SELECT count(*) FROM public.cc_settings c, jsonb_each(c.value->'WF') w, jsonb_array_elements(w.value->'stages') sg,
          jsonb_array_elements(sg->'steps') st WHERE c.key = 'eventref' AND st ? 'flag') AS steps_with_sheet_notes,
       (SELECT count(*) FROM public.cc_tasks WHERE source_flag IS NOT NULL) AS tasks_with_sheet_notes,
       (SELECT date || ' to ' || end_date FROM public.custom_events WHERE id = 'office-closed-2026-12') AS office_closed;
