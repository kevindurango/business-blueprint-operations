-- No tasks while the office is closed: existing tasks too, and repeating tasks from now on.
--   * cc_office_working_day(d): d, or the last working day (Mon–Fri) before the office closure / weekend it falls in.
--     Office closures are the calendar's "Office closed" entries (category teamaway), e.g. 22 Dec 2026 – 4 Jan 2027.
--   * Open tasks due (or starting) while the office is closed move to the last working day before the closure, with
--     a note in each task's activity. Steps on an event's own day stay (the event is that day); the check at the end
--     lists any, so they can be looked at.
--   * Repeating tasks from now on: due on a working day before a closure; daily ones skip closed days altogether
--     (cc_generate_recurring).
-- Run once in Supabase → SQL Editor, after 20261211_workflows_over_sheet_office_closure.sql. Safe to run again.

CREATE OR REPLACE FUNCTION public.cc_office_working_day(p_date date) RETURNS date
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE d date := p_date; closure_start date;
BEGIN
  IF d IS NULL THEN RETURN NULL; END IF;
  FOR i IN 1..60 LOOP
    SELECT min(e.date) INTO closure_start FROM public.custom_events e
    WHERE e.category = 'teamaway' AND d BETWEEN e.date AND coalesce(e.end_date, e.date);
    IF closure_start IS NOT NULL THEN d := closure_start - 1;
    ELSIF extract(isodow FROM d) >= 6 THEN d := d - (extract(isodow FROM d)::int - 5);
    ELSE RETURN d;
    END IF;
  END LOOP;
  RETURN d;
END $$;
REVOKE ALL ON FUNCTION public.cc_office_working_day(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cc_office_working_day(date) TO authenticated;

-- Repeating tasks: never due on a closed day.
CREATE OR REPLACE FUNCTION public.cc_generate_recurring()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r record;
  n integer;
  on_date date;
  due date;
  horizon integer;
  made integer := 0;
  firsts integer;
  holder uuid;
  role_title text;
  label text;
BEGIN
  -- Signed-in people must be on the team; the SQL Editor (no signed-in user) may run it too.
  IF auth.uid() IS NOT NULL AND NOT public.cc_can_view() THEN RETURN 0; END IF;
  FOR r IN SELECT * FROM public.cc_recurring WHERE active LOOP
    horizon := CASE r.cadence WHEN 'daily' THEN 2 WHEN 'weekly' THEN 14 WHEN 'biweekly' THEN 21
                              WHEN 'monthly' THEN 35 ELSE 56 END;
    SELECT person_id, title INTO holder, role_title FROM public.cc_roles WHERE id = r.role_id AND active;
    holder := coalesce(holder, r.person_id);
    SELECT count(*) INTO firsts FROM public.cc_tasks WHERE recurring_id = r.id;
    n := 0;
    LOOP
      on_date := public.cc_recurring_date(r.cadence, r.anchor, n);
      n := n + 1;
      EXIT WHEN n > 2000;
      -- Daily repeats are weekdays only.
      CONTINUE WHEN r.cadence = 'daily' AND public.cc_office_working_day(on_date) <> on_date;  -- daily: weekdays the office is open
      due := on_date - r.lead_days;
      -- Work is scheduled Monday to Friday, and never while the office is closed.
      due := public.cc_office_working_day(due);  -- weekends and office closures move back to the last working day
      CONTINUE WHEN due < current_date;                      -- never back-fill
      EXIT WHEN due > current_date + horizon AND firsts > 0;  -- far enough ahead (the first one is always made)
      -- "· for Mon 14 Dec" only when the task is due ahead of the date it's for (e.g. newsletter copy).
      label := r.title || CASE WHEN r.lead_days > 0 THEN ' · for ' || to_char(on_date, 'Dy FMDD Mon') ELSE '' END;
      INSERT INTO public.cc_tasks (title, description, person_id, project_id, due, original_due, priority,
                                   source, owner_role, rule, recurring_id, recurring_on, updated_by)
      VALUES (left(label, 300), r.description, holder, r.project_id, due, due, r.priority,
              'recurring', role_title,
              'Repeats ' || CASE r.cadence WHEN 'daily' THEN 'every weekday' WHEN 'biweekly' THEN 'every 2 weeks'
                                 ELSE r.cadence END
                || CASE WHEN r.lead_days > 0 THEN ', due ' || r.lead_days || ' days before' ELSE '' END,
              r.id, on_date, 'Repeating task')
      ON CONFLICT DO NOTHING;
      IF FOUND THEN made := made + 1; firsts := firsts + 1; END IF;
      EXIT WHEN due > current_date + horizon;
    END LOOP;
  END LOOP;
  RETURN made;
END;
$function$;

-- Existing open tasks.
DO $$
DECLARE t record; new_due date; new_from date;
BEGIN
  FOR t IN
    SELECT id, due, active_from, source, due_rule FROM public.cc_tasks
    WHERE NOT removed AND status <> 'done'
      AND (public.cc_office_working_day(due) IS DISTINCT FROM due AND extract(isodow FROM due) < 6
           OR public.cc_office_working_day(active_from) IS DISTINCT FROM active_from AND extract(isodow FROM active_from) < 6)
  LOOP
    -- A step on the event's own day stays where it is.
    CONTINUE WHEN t.source = 'workflow' AND (t.due_rule->>'k' = 'day'
      OR (t.due_rule->>'k' IN ('before', 'after') AND coalesce((t.due_rule->>'d')::int, 0) = 0));
    new_due := public.cc_office_working_day(t.due);
    new_from := public.cc_office_working_day(t.active_from);
    UPDATE public.cc_tasks SET due = new_due, active_from = new_from, updated_at = now() WHERE id = t.id;
    IF new_due IS DISTINCT FROM t.due THEN
      INSERT INTO public.cc_activity (task_id, text, by_label)
      VALUES (t.id, 'Due moved from ' || to_char(t.due, 'FMDy FMDD Mon') || ' to ' || to_char(new_due, 'FMDy FMDD Mon')
                    || ': the office is closed then', 'Command Centre');
    END IF;
  END LOOP;
END $$;

-- Check: open tasks still due while the office is closed (only steps on an event's own day should be listed).
SELECT t.id, t.title, t.due, t.source
FROM public.cc_tasks t
WHERE NOT t.removed AND t.status <> 'done'
  AND EXISTS (SELECT 1 FROM public.custom_events e WHERE e.category = 'teamaway' AND t.due BETWEEN e.date AND coalesce(e.end_date, e.date));
