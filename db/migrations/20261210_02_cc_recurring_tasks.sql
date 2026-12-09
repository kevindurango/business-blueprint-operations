-- Repeating tasks for the Command Centre.
-- An admin sets a task to repeat daily (weekdays), weekly, biweekly, monthly or annually. Each repeat becomes an
-- ordinary task, assigned to whoever holds the chosen role (or a named person), and created ahead of its due date:
-- daily 2 days ahead, weekly 2 weeks, biweekly 3 weeks, monthly 5 weeks, annual 8 weeks. The first repeat is
-- always created straight away. Past repeats are never back-filled. Opening the Command Centre tops them up.
-- Safe to re-run.

CREATE TABLE IF NOT EXISTS public.cc_recurring (
  id          text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  title       text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 250),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 4000),
  role_id     text REFERENCES public.cc_roles(id) ON DELETE SET NULL,
  person_id   uuid REFERENCES public.cc_people(id) ON DELETE SET NULL,
  project_id  text REFERENCES public.cc_projects(id) ON DELETE SET NULL,
  priority    text NOT NULL DEFAULT 'normal' CHECK (priority IN ('critical', 'high', 'normal', 'low')),
  cadence     text NOT NULL CHECK (cadence IN ('daily', 'weekly', 'biweekly', 'monthly', 'annual')),
  -- The first date it happens (e.g. the newsletter's send date). Each task is due lead_days before its date.
  anchor      date NOT NULL,
  lead_days   integer NOT NULL DEFAULT 0 CHECK (lead_days BETWEEN 0 AND 120),
  active      boolean NOT NULL DEFAULT true,
  created_by  text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.cc_tasks ADD COLUMN IF NOT EXISTS recurring_id text REFERENCES public.cc_recurring(id) ON DELETE SET NULL;
ALTER TABLE public.cc_tasks ADD COLUMN IF NOT EXISTS recurring_on date;
CREATE UNIQUE INDEX IF NOT EXISTS cc_tasks_recurring_once ON public.cc_tasks (recurring_id, recurring_on)
  WHERE recurring_id IS NOT NULL;

ALTER TABLE public.cc_tasks DROP CONSTRAINT IF EXISTS cc_tasks_source_check;
ALTER TABLE public.cc_tasks ADD CONSTRAINT cc_tasks_source_check
  CHECK (source IN ('hub', 'admin', 'team', 'workflow', 'recurring'));

ALTER TABLE public.cc_recurring ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cc_recurring_admin ON public.cc_recurring;
CREATE POLICY cc_recurring_admin ON public.cc_recurring FOR ALL TO authenticated
  USING (public.cc_is_admin()) WITH CHECK (public.cc_is_admin());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cc_recurring TO authenticated;

-- The n-th date of a repeat (n = 0 is the anchor).
CREATE OR REPLACE FUNCTION public.cc_recurring_date(p_cadence text, p_anchor date, p_n integer) RETURNS date
  LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_cadence
    WHEN 'daily'    THEN p_anchor + p_n
    WHEN 'weekly'   THEN p_anchor + 7 * p_n
    WHEN 'biweekly' THEN p_anchor + 14 * p_n
    WHEN 'monthly'  THEN (p_anchor + make_interval(months => p_n))::date
    WHEN 'annual'   THEN (p_anchor + make_interval(years => p_n))::date
  END;
$$;

-- Creates the upcoming repeats that don't exist yet. Returns how many tasks it created.
CREATE OR REPLACE FUNCTION public.cc_generate_recurring() RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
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
      CONTINUE WHEN r.cadence = 'daily' AND extract(isodow FROM on_date) > 5;
      due := on_date - r.lead_days;
      -- Work is scheduled Monday to Friday: a weekend due date moves back to the Friday.
      due := due - CASE extract(isodow FROM due)::int WHEN 6 THEN 1 WHEN 7 THEN 2 ELSE 0 END;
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
$$;
REVOKE ALL ON FUNCTION public.cc_generate_recurring() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cc_generate_recurring() TO authenticated;

-- Check
SELECT count(*) AS repeating_tasks_set_up FROM public.cc_recurring;
