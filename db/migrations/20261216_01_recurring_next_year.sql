-- Repeating tasks: "{next_year}" in a repeating task's title or description is replaced by the year after the one
-- the task is for (a task due in December 2027 says 2028). Otherwise cc_generate_recurring is unchanged
-- (as in 20261211_09: weekdays only, never while the office is closed).
-- Run in Supabase → SQL Editor. Safe to run again.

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
      -- "{next_year}" in a title or description: the year after the one the task is for (e.g. a December task to
      -- set up next year's Zoom meetings).
      label := replace(r.title, '{next_year}', (extract(year FROM on_date)::int + 1)::text)
               || CASE WHEN r.lead_days > 0 THEN ' · for ' || to_char(on_date, 'Dy FMDD Mon') ELSE '' END;
      INSERT INTO public.cc_tasks (title, description, person_id, project_id, due, original_due, priority,
                                   source, owner_role, rule, recurring_id, recurring_on, updated_by)
      VALUES (left(label, 300), replace(r.description, '{next_year}', (extract(year FROM on_date)::int + 1)::text), holder, r.project_id, due, due, r.priority,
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

