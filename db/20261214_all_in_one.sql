-- ALL-IN-ONE: every SQL update from 14 Dec 2026, in the right order, in one go.
-- Paste the whole file into the Supabase SQL editor and run it once. It's one transaction: if anything fails,
-- nothing is changed (send me the error). Every part is safe to run again, so it doesn't matter if you already
-- ran some of the separate files.
--   1. Tasks off the office closure, repeating tasks skip closed days      (20261211_09)
--   2. Email work as one main task for Kevin, with copy and graphics steps  (20261214_email_main_tasks)
--   3. The main-task holder's own steps wait for everyone else's            (20261214_01)
--   4. Corrected event times (Sydney time)                                  (20261214_calendar_event_times)
--   5. NSW public holidays 2027                                             (20261214_nsw_public_holidays_2027)
--   6. AI Friday every Friday from 15 Jan 2027 (after the holidays)         (20261214_ai_friday_2027)
--   7. AI Friday speaker: Andrew Wadsworth                                  (20261214_ai_friday_speaker)
--   8. Leave page counts every request                                      (20261214_02)
--   9. Automatic tasks for small and medium events                         (20261214_03)
-- Not included: the test data cleanup (check its preview first: db/cleanup) and team birthdays (sent separately).
-- The result at the end is a short check of what's in place.

BEGIN;


-- ==================== 1. 20261211_09_no_tasks_while_office_closed.sql ====================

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


-- ==================== 2. 20261214_email_main_tasks.sql ====================

-- Email work in every workflow becomes one main task for Kevin with steps:
--   * copy (writing the emails)            → Lyn     (member-comms; not for the NZ Sales Tour)
--   * graphics (email banners)             → Albert  (graphic-designer)
--   * set up / test / schedule / send      → Kevin   (crm-automations)
-- A main task is done by itself once all its steps are done. Existing copy, banner and send steps are grouped
-- under the main task (not duplicated); a missing copy, graphics or Ontraport step is added.
-- Not changed: transactional or personal emails (Balesin invoice emails, speaker emails, support inbox
-- monitoring) and the promo SMS.
-- Only new projects get this: projects already approved from a workflow are never changed.
-- Every changed workflow gets a new revision and a history entry, so it can be restored from the Workflows page.
-- One self-contained statement (no helper tables or functions), so it runs as-is in the Supabase SQL editor.
-- Safe to re-run: steps that exist are not added again.
-- Needs the app version with main tasks in workflows (WfStep.parent).

DO $seed$
DECLARE
  ops jsonb := $ops$[
  {"main_desc": "Main task for this event's emails. Lyn writes the copy, Albert makes the graphics, then Kevin sets up, tests and schedules them in Ontraport. It is done by itself once all its steps are done."},
  {"op": "add", "wf": "ww", "stage_of": "WM03", "before": "WM03", "step": {"id": "WMEM", "t": "Emails: this month's newsletter email", "c": "EML", "when": {"k": "first", "d": 7}, "owner": "CRM Coordinator", "desc": "Main task for this event's emails. Lyn writes the copy, Albert makes the graphics, then Kevin sets up, tests and schedules them in Ontraport. It is done by itself once all its steps are done."}},
  {"op": "add", "wf": "ww", "stage_of": "WM03", "step": {"id": "WMEM1", "t": "Set up, test and schedule the newsletter email in Ontraport", "c": "EML", "when": {"k": "first", "d": 7}, "owner": "CRM Coordinator", "desc": "Build the newsletter email in Ontraport with Lyn's copy and Albert's banner, send a test, then schedule it."}},
  {"op": "under", "wf": "ww", "main": "WMEM", "steps": ["WM03", "WM05", "WMEM1"]},
  {"op": "wait", "wf": "ww", "step": "WMEM1", "dep": "WM03"},
  {"op": "wait", "wf": "ww", "step": "WMEM1", "dep": "WM05"},
  {"op": "role", "wf": "ww", "steps": ["WMEM", "WMEM1"], "role": "crm-automations"},
  {"op": "role", "wf": "ww", "steps": ["WM03"], "role": "member-comms"},
  {"op": "role", "wf": "ww", "steps": ["WM05"], "role": "graphic-designer"},
  {"op": "add", "wf": "wle", "stage_of": "WL04", "before": "WL04", "step": {"id": "WLEM", "t": "Emails: this month's live event reminder emails", "c": "EML", "when": {"k": "first", "d": 14}, "owner": "CRM Coordinator", "desc": "Main task for this event's emails. Lyn writes the copy, Albert makes the graphics, then Kevin sets up, tests and schedules them in Ontraport. It is done by itself once all its steps are done."}},
  {"op": "add", "wf": "wle", "stage_of": "WL04", "before": "WL04", "step": {"id": "WLEM1", "t": "Write the reminder email copy for this month's live events", "c": "EML", "when": {"k": "first", "d": 21}, "owner": "Member Comms", "desc": "Copy for the automated reminder emails (topics, dates, times; the Zoom links are added in Ontraport)."}},
  {"op": "under", "wf": "wle", "main": "WLEM", "steps": ["WLEM1", "WL05", "WL04", "WL09"]},
  {"op": "wait", "wf": "wle", "step": "WL04", "dep": "WLEM1"},
  {"op": "wait", "wf": "wle", "step": "WL04", "dep": "WL05"},
  {"op": "role", "wf": "wle", "steps": ["WLEM", "WL04", "WL09"], "role": "crm-automations"},
  {"op": "role", "wf": "wle", "steps": ["WLEM1"], "role": "member-comms"},
  {"op": "role", "wf": "wle", "steps": ["WL05"], "role": "graphic-designer"},
  {"op": "add", "wf": "conf", "stage_of": "C18", "before": "C18", "step": {"id": "CEM", "t": "Emails: conference email campaign (sequences and promo sends)", "c": "EML", "when": {"k": "day"}, "owner": "CRM Coordinator", "desc": "Main task for this event's emails. Lyn writes the copy, Albert makes the graphics, then Kevin sets up, tests and schedules them in Ontraport. It is done by itself once all its steps are done."}},
  {"op": "add", "wf": "conf", "stage_of": "C12", "step": {"id": "CEM1", "t": "Set up and test the confirmation, reminder and promo email sequences in Ontraport", "c": "EML", "when": {"k": "before", "d": 80}, "owner": "CRM Coordinator", "desc": "Build the sequences with the approved copy and banner, send tests, then schedule them."}},
  {"op": "under", "wf": "conf", "main": "CEM", "steps": ["C08", "C10", "C11", "C12", "C13", "C30", "CEM1", "C18", "C19", "C20", "C21", "C22", "C23"]},
  {"op": "wait", "wf": "conf", "step": "CEM1", "dep": "C08"},
  {"op": "wait", "wf": "conf", "step": "CEM1", "dep": "C10"},
  {"op": "wait", "wf": "conf", "step": "CEM1", "dep": "C11"},
  {"op": "wait", "wf": "conf", "step": "CEM1", "dep": "C12"},
  {"op": "role", "wf": "conf", "steps": ["CEM", "CEM1", "C18", "C19", "C20", "C21", "C22", "C23"], "role": "crm-automations"},
  {"op": "role", "wf": "conf", "steps": ["C10", "C11", "C12", "C13", "C30"], "role": "member-comms"},
  {"op": "role", "wf": "conf", "steps": ["C08"], "role": "graphic-designer"},
  {"op": "add", "wf": "intlconf", "stage_of": "C18", "before": "C18", "step": {"id": "CEM", "t": "Emails: conference email campaign (sequences and promo sends)", "c": "EML", "when": {"k": "day"}, "owner": "CRM Coordinator", "desc": "Main task for this event's emails. Lyn writes the copy, Albert makes the graphics, then Kevin sets up, tests and schedules them in Ontraport. It is done by itself once all its steps are done."}},
  {"op": "add", "wf": "intlconf", "stage_of": "C12", "step": {"id": "CEM1", "t": "Set up and test the confirmation, reminder and promo email sequences in Ontraport", "c": "EML", "when": {"k": "before", "d": 80}, "owner": "CRM Coordinator", "desc": "Build the sequences with the approved copy and banner, send tests, then schedule them."}},
  {"op": "under", "wf": "intlconf", "main": "CEM", "steps": ["C08", "C10", "C11", "C12", "C13", "C30", "CEM1", "C18", "C19", "C20", "C21", "C22", "C23"]},
  {"op": "wait", "wf": "intlconf", "step": "CEM1", "dep": "C08"},
  {"op": "wait", "wf": "intlconf", "step": "CEM1", "dep": "C10"},
  {"op": "wait", "wf": "intlconf", "step": "CEM1", "dep": "C11"},
  {"op": "wait", "wf": "intlconf", "step": "CEM1", "dep": "C12"},
  {"op": "role", "wf": "intlconf", "steps": ["CEM", "CEM1", "C18", "C19", "C20", "C21", "C22", "C23"], "role": "crm-automations"},
  {"op": "role", "wf": "intlconf", "steps": ["C10", "C11", "C12", "C13", "C30"], "role": "member-comms"},
  {"op": "role", "wf": "intlconf", "steps": ["C08"], "role": "graphic-designer"},
  {"op": "add", "wf": "masters", "stage_of": "MR07", "before": "MR07", "step": {"id": "MREM", "t": "Emails: Masters Retreat invitation emails", "c": "EML", "when": {"k": "before", "d": 60}, "owner": "CRM Coordinator", "desc": "Main task for this event's emails. Lyn writes the copy, Albert makes the graphics, then Kevin sets up, tests and schedules them in Ontraport. It is done by itself once all its steps are done."}},
  {"op": "under", "wf": "masters", "main": "MREM", "steps": ["MR03", "MR05", "MR07", "MR11"]},
  {"op": "role", "wf": "masters", "steps": ["MREM", "MR07", "MR11"], "role": "crm-automations"},
  {"op": "role", "wf": "masters", "steps": ["MR05"], "role": "member-comms"},
  {"op": "role", "wf": "masters", "steps": ["MR03"], "role": "graphic-designer"},
  {"op": "drop", "wf": "nztour", "steps": ["NZTEM1", "NZTPE1"]},
  {"op": "add", "wf": "nztour", "stage_of": "NZT14", "before": "NZT14", "step": {"id": "NZTEM", "t": "Emails: NZ tour promo emails", "c": "EML", "when": {"k": "first", "d": 49}, "owner": "CRM Coordinator", "desc": "Main task for these emails. Albert makes the banners, then Kevin sets up, tests and sends them in Ontraport. It is done by itself once all its steps are done."}},
  {"op": "add", "wf": "nztour", "stage_of": "NZT14", "before": "NZT14", "step": {"id": "NZTEM2", "t": "Create the NZ tour promo email banners", "c": "GFX", "when": {"k": "first", "d": 56}, "owner": "Graphics Designer"}},
  {"op": "under", "wf": "nztour", "main": "NZTEM", "steps": ["NZTEM2", "NZT14"]},
  {"op": "wait", "wf": "nztour", "step": "NZT14", "dep": "NZTEM2"},
  {"op": "add", "wf": "nztour", "stage_of": "NZTP5", "before": "NZTP5", "step": {"id": "NZTPEM", "t": "Emails: thank-you emails for this city", "c": "EML", "when": {"k": "after", "d": 1}, "owner": "CRM Coordinator", "desc": "Main task for these emails. Albert makes the banners, then Kevin sets up, tests and sends them in Ontraport. It is done by itself once all its steps are done."}},
  {"op": "add", "wf": "nztour", "stage_of": "NZTP5", "before": "NZTP5", "step": {"id": "NZTPE2", "t": "Create the thank-you email banner", "c": "GFX", "when": {"k": "before", "d": 3}, "owner": "Graphics Designer"}},
  {"op": "under", "wf": "nztour", "main": "NZTPEM", "steps": ["NZTPE2", "NZTP5"]},
  {"op": "wait", "wf": "nztour", "step": "NZTP5", "dep": "NZTPE2"},
  {"op": "role", "wf": "nztour", "steps": ["NZTEM", "NZT14", "NZTPEM", "NZTP5"], "role": "crm-automations"},
  {"op": "role", "wf": "nztour", "steps": ["NZTEM2", "NZTPE2"], "role": "graphic-designer"},
  {"op": "add", "wf": "ateam", "stage_of": "AT02", "before": "AT02", "step": {"id": "ATEM", "t": "Emails: this month's A-Team emails", "c": "EML", "when": {"k": "first", "d": 7}, "owner": "CRM Coordinator", "desc": "Main task for this event's emails. Lyn writes the copy, Albert makes the graphics, then Kevin sets up, tests and schedules them in Ontraport. It is done by itself once all its steps are done."}},
  {"op": "add", "wf": "ateam", "stage_of": "AT02", "before": "AT02", "step": {"id": "ATEM1", "t": "Write this month's A-Team reminder email copy (3-day and 24-hour)", "c": "EML", "when": {"k": "first", "d": 21}, "owner": "Member Comms"}},
  {"op": "add", "wf": "ateam", "stage_of": "AT02", "before": "AT02", "step": {"id": "ATEM2", "t": "Provide this month's A-Team email banner (season's approved design)", "c": "GFX", "when": {"k": "first", "d": 21}, "owner": "Graphics Designer"}},
  {"op": "under", "wf": "ateam", "main": "ATEM", "steps": ["ATEM1", "ATEM2", "AT02", "AT04"]},
  {"op": "wait", "wf": "ateam", "step": "AT02", "dep": "ATEM2"},
  {"op": "wait", "wf": "ateam", "step": "AT04", "dep": "ATEM1"},
  {"op": "role", "wf": "ateam", "steps": ["ATEM", "AT02", "AT04"], "role": "crm-automations"},
  {"op": "role", "wf": "ateam", "steps": ["ATEM1"], "role": "member-comms"},
  {"op": "role", "wf": "ateam", "steps": ["ATEM2"], "role": "graphic-designer"}
]$ops$::jsonb;
  ref jsonb;            -- the whole event reference
  orig jsonb;           -- WF before the changes
  roles_before jsonb := '{}';
  main_desc text;
  o jsonb; w jsonb; wid text; s text; p int[]; b int[]; m int[]; steps jsonb; aft jsonb; at int; pre text; d int;
  r record; changed text[] := '{}';
BEGIN
  SELECT value INTO ref FROM public.cc_settings WHERE key = 'eventref' FOR UPDATE;
  IF ref IS NULL THEN RAISE EXCEPTION 'The event reference (cc_settings eventref) is missing.'; END IF;
  orig := ref->'WF';
  main_desc := ops->0->>'main_desc';
  SELECT coalesce(jsonb_object_agg(k, public.cc_workflow_roles(k)), '{}') INTO roles_before FROM jsonb_object_keys(orig) k;

  -- Deep Dive, Online Round Table Day, Wealth Building Summit (and any copy of them):
  -- "Graphic assets (… email banners …)" (Albert) + "Email copies: …" (Lyn) + a new Ontraport step (Kevin).
  FOR r IN
    SELECT wk.key AS wid,
      (SELECT sp.v FROM jsonb_array_elements(wk.value->'stages') st(v), jsonb_array_elements(st.v->'steps') sp(v)
        WHERE sp.v->>'t' LIKE 'Email copies:%' AND sp.v->'when'->>'k' = 'before' LIMIT 1) AS copy,
      (SELECT sp.v->>'id' FROM jsonb_array_elements(wk.value->'stages') st(v), jsonb_array_elements(st.v->'steps') sp(v)
        WHERE sp.v->>'t' ILIKE 'Graphic assets%email banners%' LIMIT 1) AS gfx
    FROM jsonb_each(orig) wk
  LOOP
    CONTINUE WHEN r.copy IS NULL;
    pre := regexp_replace(r.copy->>'id', '[0-9]+$', '');
    d := greatest(coalesce((r.copy->'when'->>'d')::int, 8) - 7, 1);
    ops := jsonb_build_array(
      jsonb_build_object('op', 'add', 'wf', r.wid, 'stage_of', r.copy->>'id', 'before', coalesce(r.gfx, r.copy->>'id'),
        'step', jsonb_build_object('id', pre || 'EM', 't', 'Emails: promotional/newsletter, confirmation and reminder emails',
          'c', 'EML', 'when', jsonb_build_object('k', 'before', 'd', d), 'owner', 'CRM Coordinator', 'desc', main_desc)),
      jsonb_build_object('op', 'add', 'wf', r.wid, 'stage_of', r.copy->>'id',
        'step', jsonb_build_object('id', pre || 'EM1', 't', 'Set up, test and schedule the emails in Ontraport', 'c', 'EML',
          'when', jsonb_build_object('k', 'before', 'd', d), 'owner', 'CRM Coordinator',
          'desc', 'Build the promotional/newsletter, confirmation and reminder emails in Ontraport with the approved copy and banners, send a test, then schedule them.')),
      jsonb_build_object('op', 'under', 'wf', r.wid, 'main', pre || 'EM', 'steps', jsonb_build_array(r.gfx, r.copy->>'id', pre || 'EM1')),
      jsonb_build_object('op', 'wait', 'wf', r.wid, 'step', pre || 'EM1', 'dep', r.copy->>'id'),
      jsonb_build_object('op', 'wait', 'wf', r.wid, 'step', pre || 'EM1', 'dep', r.gfx),
      jsonb_build_object('op', 'role', 'wf', r.wid, 'steps', jsonb_build_array(pre || 'EM', pre || 'EM1'), 'role', 'crm-automations'),
      jsonb_build_object('op', 'role', 'wf', r.wid, 'steps', jsonb_build_array(r.copy->>'id'), 'role', 'member-comms'),
      jsonb_build_object('op', 'role', 'wf', r.wid, 'steps', jsonb_build_array(r.gfx), 'role', 'graphic-designer')
    ) || ops;
  END LOOP;

  FOR o IN SELECT v FROM jsonb_array_elements(ops) v WHERE v ? 'op' LOOP
    wid := o->>'wf';
    w := ref->'WF'->wid;
    CONTINUE WHEN w IS NULL;

    IF o->>'op' = 'add' THEN
      -- add a step (unless one with its id exists) to the stage of another step, before a given step
      SELECT ARRAY[(st.i - 1)::int, (sp.j - 1)::int] INTO p FROM jsonb_array_elements(w->'stages') WITH ORDINALITY st(v, i),
        jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j) WHERE sp.v->>'id' = o->'step'->>'id' LIMIT 1;
      CONTINUE WHEN p IS NOT NULL;
      SELECT ARRAY[(st.i - 1)::int, (sp.j - 1)::int] INTO m FROM jsonb_array_elements(w->'stages') WITH ORDINALITY st(v, i),
        jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j) WHERE sp.v->>'id' = o->>'stage_of' LIMIT 1;
      CONTINUE WHEN m IS NULL;
      b := NULL;
      SELECT ARRAY[(st.i - 1)::int, (sp.j - 1)::int] INTO b FROM jsonb_array_elements(w->'stages') WITH ORDINALITY st(v, i),
        jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j) WHERE sp.v->>'id' = o->>'before' LIMIT 1;
      steps := w->'stages'->m[1]->'steps';
      at := CASE WHEN b IS NOT NULL AND b[1] = m[1] THEN b[2] ELSE jsonb_array_length(steps) END;
      SELECT jsonb_agg(v ORDER BY ord) INTO steps FROM (
        SELECT v, (i - 1)::numeric AS ord FROM jsonb_array_elements(steps) WITH ORDINALITY e(v, i)
        UNION ALL SELECT o->'step', at - 0.5) x;
      w := jsonb_set(w, ARRAY['stages', m[1]::text, 'steps'], steps);

    ELSIF o->>'op' = 'under' THEN
      -- make steps subtasks of a main step
      SELECT ARRAY[(st.i - 1)::int, (sp.j - 1)::int] INTO m FROM jsonb_array_elements(w->'stages') WITH ORDINALITY st(v, i),
        jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j) WHERE sp.v->>'id' = o->>'main' LIMIT 1;
      CONTINUE WHEN m IS NULL;
      FOR s IN SELECT jsonb_array_elements_text(o->'steps') LOOP
        p := NULL;
        SELECT ARRAY[(st.i - 1)::int, (sp.j - 1)::int] INTO p FROM jsonb_array_elements(w->'stages') WITH ORDINALITY st(v, i),
          jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j) WHERE sp.v->>'id' = s LIMIT 1;
        IF p IS NOT NULL THEN
          w := jsonb_set(w, ARRAY['stages', p[1]::text, 'steps', p[2]::text, 'parent'], to_jsonb(o->>'main'));
        END IF;
      END LOOP;

    ELSIF o->>'op' = 'wait' THEN
      -- a step also waits for another
      p := NULL; m := NULL;
      SELECT ARRAY[(st.i - 1)::int, (sp.j - 1)::int] INTO p FROM jsonb_array_elements(w->'stages') WITH ORDINALITY st(v, i),
        jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j) WHERE sp.v->>'id' = o->>'step' LIMIT 1;
      SELECT ARRAY[(st.i - 1)::int, (sp.j - 1)::int] INTO m FROM jsonb_array_elements(w->'stages') WITH ORDINALITY st(v, i),
        jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j) WHERE sp.v->>'id' = o->>'dep' LIMIT 1;
      CONTINUE WHEN p IS NULL OR m IS NULL;
      aft := coalesce(w->'stages'->p[1]->'steps'->p[2]->'after', '[]');
      CONTINUE WHEN aft ? (o->>'dep');
      w := jsonb_set(w, ARRAY['stages', p[1]::text, 'steps', p[2]::text, 'after'], aft || to_jsonb(o->>'dep'));

    ELSIF o->>'op' = 'drop' THEN
      -- remove steps (and anything waiting for them)
      SELECT jsonb_agg(jsonb_set(st.v, '{steps}', coalesce((
        SELECT jsonb_agg(CASE WHEN sp.v ? 'after' THEN jsonb_set(sp.v, '{after}', coalesce(
                   (SELECT jsonb_agg(a) FROM jsonb_array_elements_text(sp.v->'after') a
                     WHERE NOT (o->'steps') ? a), '[]')) ELSE sp.v END ORDER BY sp.j)
        FROM jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j)
        WHERE NOT (o->'steps') ? (sp.v->>'id')), '[]')) ORDER BY st.i)
      INTO steps FROM jsonb_array_elements(w->'stages') WITH ORDINALITY st(v, i);
      w := jsonb_set(w, '{stages}', steps);
      DELETE FROM public.cc_step_roles
      WHERE workflow = wid AND step_id IN (SELECT jsonb_array_elements_text(o->'steps'));

    ELSIF o->>'op' = 'role' THEN
      -- who each step goes to (only steps that exist)
      INSERT INTO public.cc_step_roles (workflow, step_id, role_id)
      SELECT wid, x, o->>'role' FROM jsonb_array_elements_text(o->'steps') x
      WHERE EXISTS (SELECT 1 FROM public.cc_roles WHERE id = o->>'role')
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(w->'stages') st(v), jsonb_array_elements(st.v->'steps') sp(v)
                    WHERE sp.v->>'id' = x)
      ON CONFLICT (workflow, step_id) DO UPDATE SET role_id = excluded.role_id, updated_at = now();
    END IF;

    ref := jsonb_set(ref, ARRAY['WF', wid], w);
  END LOOP;

  -- Save: a new revision and a history entry for each changed workflow (as the Workflows page does).
  FOR wid IN SELECT k FROM jsonb_object_keys(ref->'WF') k LOOP
    CONTINUE WHEN (ref->'WF'->wid) - 'rev' = coalesce(orig->wid, '{}') - 'rev';
    ref := jsonb_set(ref, ARRAY['WF', wid],
      ((ref->'WF'->wid) - 'rev') || jsonb_build_object('rev', coalesce((orig->wid->>'rev')::int, 0) + 1));
    INSERT INTO public.cc_workflow_history (workflow, action, summary, previous, value, by_label, roles_before, roles_after)
    VALUES (wid, 'save', 'Email steps grouped under one main email task (Kevin), with copy (Lyn) and graphics (Albert) steps',
            orig->wid, ref->'WF'->wid, 'Command Centre', roles_before->wid, public.cc_workflow_roles(wid));
    changed := changed || wid;
  END LOOP;
  UPDATE public.cc_settings SET value = ref, updated_at = now() WHERE key = 'eventref';
  RAISE NOTICE 'Workflows changed: %', CASE WHEN cardinality(changed) = 0 THEN 'none (already done)' ELSE array_to_string(changed, ', ') END;
END
$seed$;

-- Check: each workflow's main email task and its steps.
SELECT w.key AS workflow, sp.v->>'parent' AS main_task, string_agg(sp.v->>'id', ', ') AS steps
FROM public.cc_settings s, jsonb_each(s.value->'WF') w,
     jsonb_array_elements(w.value->'stages') st(v), jsonb_array_elements(st.v->'steps') sp(v)
WHERE s.key = 'eventref' AND sp.v ? 'parent'
GROUP BY 1, 2 ORDER BY 1, 2;


-- ==================== 3. 20261214_01_cc_main_holder_waits.sql ====================

-- Main tasks: the person holding the main task only gets their own steps once everyone else's steps are done.
-- Example: "Emails: …" is Kevin's main task; Lyn writes the copy and Albert makes the banners. Kevin's steps
-- under it (set up in Ontraport, the sends) stay locked ("Waiting for a previous step") until Lyn's and Albert's
-- steps are done, then they become active, the same way any step waits for the one before it.
-- The rule is kept up to date by itself: it follows changes of who holds the main task or a step, steps added,
-- moved or removed. Links it adds are marked (auto_holder) so it never removes links someone set up by hand.
-- An admin can still override a locked step, as for any locked step.
-- Applies to existing tasks with steps too. Safe to re-run.

ALTER TABLE public.cc_task_deps ADD COLUMN IF NOT EXISTS auto_holder boolean NOT NULL DEFAULT false;

-- The links the rule wants for one main task: each of the holder's own steps waits for every other step not
-- held by them. (Skipped where the other step already waits for the holder's step, directly or further back,
-- so steps can never end up waiting for each other.)
CREATE OR REPLACE FUNCTION public.cc_holder_wanted(p_parent text) RETURNS TABLE (task_id text, depends_on text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT mine.id, other.id
  FROM public.cc_tasks par
  JOIN public.cc_tasks mine ON mine.parent_id = par.id AND NOT mine.removed AND mine.person_id = par.person_id
  JOIN public.cc_tasks other ON other.parent_id = par.id AND other.id <> mine.id AND NOT other.removed
                             AND other.person_id IS DISTINCT FROM par.person_id
  WHERE par.id = p_parent AND NOT par.removed AND par.person_id IS NOT NULL
    AND NOT EXISTS (
      WITH RECURSIVE up(id) AS (
        SELECT d.depends_on FROM public.cc_task_deps d WHERE d.task_id = other.id
        UNION SELECT d.depends_on FROM public.cc_task_deps d JOIN up ON d.task_id = up.id)
      SELECT 1 FROM up WHERE up.id = mine.id);
$$;

-- Make the "holder waits" links of one main task exactly right.
CREATE OR REPLACE FUNCTION public.cc_sync_holder_deps(p_parent text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_parent IS NULL THEN RETURN; END IF;
  -- Remove links this rule added that no longer apply (a step left, changed hands, or was removed).
  DELETE FROM public.cc_task_deps d
  WHERE d.auto_holder
    AND (d.task_id IN (SELECT id FROM public.cc_tasks WHERE parent_id = p_parent)
         OR d.depends_on IN (SELECT id FROM public.cc_tasks WHERE parent_id = p_parent))
    AND (d.task_id, d.depends_on) NOT IN (SELECT w.task_id, w.depends_on FROM public.cc_holder_wanted(p_parent) w);
  INSERT INTO public.cc_task_deps (task_id, depends_on, auto_holder)
  SELECT w.task_id, w.depends_on, true FROM public.cc_holder_wanted(p_parent) w
  ON CONFLICT (task_id, depends_on) DO NOTHING;
END $$;

-- Keep it right when tasks are added, change hands, move to another main task, or are removed.
CREATE OR REPLACE FUNCTION public.cc_holder_deps_trigger() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.cc_sync_holder_deps(NEW.parent_id);
    IF EXISTS (SELECT 1 FROM public.cc_tasks WHERE parent_id = NEW.id) THEN PERFORM public.cc_sync_holder_deps(NEW.id); END IF;
    RETURN NULL;
  END IF;
  IF NEW.parent_id IS DISTINCT FROM OLD.parent_id THEN PERFORM public.cc_sync_holder_deps(OLD.parent_id); END IF;
  PERFORM public.cc_sync_holder_deps(NEW.parent_id);
  -- This task is itself a main task and changed hands (or was removed/restored).
  IF EXISTS (SELECT 1 FROM public.cc_tasks WHERE parent_id = NEW.id) THEN PERFORM public.cc_sync_holder_deps(NEW.id); END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS cc_tasks_holder_deps ON public.cc_tasks;
CREATE TRIGGER cc_tasks_holder_deps AFTER INSERT OR UPDATE OF person_id, parent_id, removed ON public.cc_tasks
  FOR EACH ROW EXECUTE FUNCTION public.cc_holder_deps_trigger();

REVOKE ALL ON FUNCTION public.cc_holder_wanted(text), public.cc_sync_holder_deps(text), public.cc_holder_deps_trigger() FROM PUBLIC, anon, authenticated;

-- Existing tasks with steps.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT DISTINCT parent_id FROM public.cc_tasks WHERE parent_id IS NOT NULL AND NOT removed LOOP
    PERFORM public.cc_sync_holder_deps(r.parent_id);
  END LOOP;
END $$;


-- ==================== 4. 20261214_calendar_event_times.sql ====================

-- Calendar update (Dec 2026): correct times for these events, all in Sydney time.
--   Deep Dive                9:00am – 12:00pm
--   Workshop Wednesday       10:00am – 11:30am
--   AUS Sales Events         9:00am – 5:00pm
--   Wealth Building Summit   9:00am – 5:00pm
--   Work Week @ WrkPod       9:00am – 5:00pm
-- Only events from today on are changed (past events keep what they had). The Add event form already fills these
-- times in for new events of these types.
-- Safe to re-run. One statement, so it runs as-is in the Supabase SQL editor.

WITH t(category, time) AS (VALUES
  ('deepdive',  '09:00 – 12:00 (Sydney time)'),
  ('workshop',  '10:00 – 11:30 (Sydney time)'),
  ('ausevents', '09:00 – 17:00 (Sydney time)'),
  ('wealth',    '09:00 – 17:00 (Sydney time)'),
  ('workweek',  '09:00 – 17:00 (Sydney time)'))
UPDATE public.custom_events e
SET time = t.time, revision = coalesce(e.revision, 0) + 1
FROM t
WHERE e.category = t.category
  AND coalesce(e.end_date, e.date) >= current_date
  AND e.time IS DISTINCT FROM t.time
RETURNING e.category, e.title, e.date, e.time;


-- ==================== 5. 20261214_nsw_public_holidays_2027.sql ====================

-- NSW public holidays 2027 on the calendar (event type "Main Public Holiday (AU)", shown on the Master, Members,
-- Aus, NZ and Team calendars).
--   * Fixes the June holiday: the King's Birthday in NSW is the second Monday of June, Mon 14 June 2027
--     (it was on Mon 7 June, the Western Australia Day date).
--   * Adds the ones the 2027 Master Calendar didn't have: New Year's Day, Australia Day, Anzac Day, Labour Day,
--     and the additional days for Christmas and Boxing Day (which fall on a weekend in 2027).
--   * Easter (Good Friday to Easter Monday, 26–29 March) and Christmas/Boxing Day were already on the calendar.
-- Not included: the NSW Bank Holiday (Mon 2 Aug 2027), which is for banks only, not a general public holiday.
-- Safe to re-run: a holiday is only added if there isn't already one on that date. One statement, so it runs as-is
-- in the Supabase SQL editor.

WITH fix_june AS (
  UPDATE public.custom_events
  SET title = 'King''s Birthday', date = '2027-06-14', short = 'KING''S BIRTHDAY', location = 'NSW',
      revision = coalesce(revision, 0) + 1
  WHERE category = 'holiday' AND date = '2027-06-07'
    AND NOT EXISTS (SELECT 1 FROM public.custom_events WHERE category = 'holiday' AND date = '2027-06-14')
  RETURNING id, title, date
),
h(id, title, date, short) AS (VALUES
  ('nsw2027-new-years-day',      'New Year''s Day',                 date '2027-01-01', 'NEW YEAR''S DAY'),
  ('nsw2027-australia-day',      'Australia Day',                   date '2027-01-26', 'AUSTRALIA DAY'),
  ('nsw2027-anzac-day',          'Anzac Day',                       date '2027-04-25', 'ANZAC DAY'),
  ('nsw2027-labour-day',         'Labour Day',                      date '2027-10-04', 'LABOUR DAY'),
  ('nsw2027-christmas-extra',    'Christmas Day (additional day)',  date '2027-12-27', 'CHRISTMAS (ADDITIONAL DAY)'),
  ('nsw2027-boxing-day-extra',   'Boxing Day (additional day)',     date '2027-12-28', 'BOXING DAY (ADDITIONAL DAY)')),
added AS (
  INSERT INTO public.custom_events (id, series_id, title, date, end_date, time, location, category, description, short, show_in)
  SELECT h.id, h.id, h.title, h.date, NULL, 'All day', 'NSW', 'holiday', 'NSW public holiday.', h.short,
         ARRAY['members', 'aus', 'nz']
  FROM h
  WHERE NOT EXISTS (SELECT 1 FROM public.custom_events e
                    WHERE e.category = 'holiday' AND h.date BETWEEN e.date AND coalesce(e.end_date, e.date))
  ON CONFLICT (id) DO NOTHING
  RETURNING id, title, date
)
SELECT 'moved' AS change, title, date FROM fix_june
UNION ALL SELECT 'added', title, date FROM added
ORDER BY date;


-- ==================== 6. 20261214_ai_friday_2027.sql ====================

-- AI Friday 2027: every Friday from 15 January 2027 (10:00–11:30 Sydney time, online), except
--   * Fridays in a conference or special event week: when conference days or a special event fall on that Friday or
--     earlier that week (Monday–Thursday), e.g. Conference In-Person 1–4 Feb → no AI Friday on 5 Feb;
--     "special events": Int'l Conference / Balesin, Wealth Building Summit, Work Week @ WrkPod, iGrow,
--     Masters Retreat, Online Round Table Day;
--   * Fridays the office is closed, and public holidays (e.g. Good Friday).
-- The skipped dates are worked out from the calendar when this runs, so run it after the 2027 events are in.
-- Safe to re-run: a Friday that already has an AI Friday is left alone. One statement, so it runs as-is in the
-- Supabase SQL editor. The result lists every Friday and whether it was added or skipped (and why).

WITH fridays AS (
  SELECT d::date AS d FROM generate_series(date '2027-01-15', date '2027-12-31', interval '7 days') d
),
why AS (
  SELECT f.d,
    (SELECT string_agg(DISTINCT e.title, ', ') FROM public.custom_events e
      WHERE (e.category IN ('masterclass', 'blueprint', 'roundtable', 'conference', 'wealth', 'workweek', 'igrow',
                            'masters', 'mastersbalesin', 'onlineroundtable')
             OR e.day_categories && ARRAY['masterclass', 'blueprint', 'roundtable'])
        AND e.date <= f.d AND coalesce(e.end_date, e.date) >= f.d - 4) AS event_week,
    (SELECT string_agg(DISTINCT e.title, ', ') FROM public.custom_events e
      WHERE e.category = 'teamaway' AND f.d BETWEEN e.date AND coalesce(e.end_date, e.date)) AS office_closed,
    (SELECT string_agg(DISTINCT e.title, ', ') FROM public.custom_events e
      WHERE e.category IN ('holiday', 'publicholiday') AND f.d BETWEEN e.date AND coalesce(e.end_date, e.date)) AS holiday,
    EXISTS (SELECT 1 FROM public.custom_events e WHERE e.category = 'funwithai' AND e.date = f.d) AS already
  FROM fridays f
),
added AS (
  INSERT INTO public.custom_events (id, series_id, title, date, time, location, category, description, show_in, short, speaker)
  SELECT 'aifriday-' || to_char(w.d, 'YYYY-MM-DD'), 'aifriday-2027', 'AI Friday', w.d, '10:00 – 11:30 (Sydney time)',
         'Online', 'funwithai', 'Weekly AI Friday session.', ARRAY['members', 'aus', 'nz'], 'AI FRIDAY', 'Andrew Wadsworth'
  FROM why w
  WHERE w.event_week IS NULL AND w.office_closed IS NULL AND w.holiday IS NULL AND NOT w.already
  ON CONFLICT (id) DO NOTHING
  RETURNING date
)
SELECT to_char(w.d, 'Dy DD Mon YYYY') AS friday,
       CASE WHEN w.d IN (SELECT date FROM added) THEN 'added'
            WHEN w.already THEN 'already there'
            ELSE 'skipped: ' || coalesce('event week (' || w.event_week || ')', 'office closed', 'public holiday (' || w.holiday || ')')
       END AS result
FROM why w ORDER BY w.d;


-- ==================== 7. 20261214_ai_friday_speaker.sql ====================

-- Fun with AI Friday has a fixed speaker: Andrew Wadsworth. Sets it on every AI Friday from today on that has no
-- speaker yet (the Add event form fills it in for new ones). Shown on the event and at the top of its project.
-- Safe to re-run. One statement, so it runs as-is in the Supabase SQL editor.
UPDATE public.custom_events
SET speaker = 'Andrew Wadsworth', revision = coalesce(revision, 0) + 1
WHERE category = 'funwithai' AND coalesce(end_date, date) >= current_date AND coalesce(trim(speaker), '') = ''
RETURNING title, date, speaker;


-- ==================== 8. 20261214_02_leave_by_series.sql ====================

-- Leave page fix: count a leave request by its series, not only by its "main" row.
-- A multi-day leave entry that was moved or edited on the calendar is saved as one row per day (ids "…--2027-01-05"),
-- all sharing one series id, and none of them is the series' own row. The Command Centre Leave page, the leave
-- tracker and the leave preview only looked at rows whose id equals the series id, so those requests were missed
-- (the page showed 0 waiting while the calendar showed them).
-- Now: one request per series (its first day's row is the one approved or declined; approving updates every row of
-- the series), working days added up across its rows. Pending requests are always listed, even when they're in a
-- later leave year than the one shown.
-- Run in Supabase → SQL Editor. Safe to run again.

CREATE OR REPLACE FUNCTION public.leave_requests(p_on date DEFAULT current_date)
RETURNS TABLE (id text, owner_id uuid, person_name text, start_date date, end_date date, status text, note text,
               revision integer, working_days integer, unpaid integer, paid integer, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH yr AS (SELECT public.leave_year_start(p_on) AS ys),
  series AS (
    SELECT e.series_id,
      (array_agg(e.id ORDER BY e.date))[1] AS id,
      (array_agg(e.revision ORDER BY e.date))[1] AS revision,
      (array_agg(e.owner_id) FILTER (WHERE e.owner_id IS NOT NULL))[1] AS owner_id,
      max(e.person_name) AS person_name,
      min(e.date) AS start_date, max(coalesce(e.end_date, e.date)) AS end_date,
      CASE WHEN bool_or(e.leave_status = 'pending') OR bool_or(e.leave_status IS NULL) THEN 'pending'
           WHEN bool_or(e.leave_status = 'approved') THEN 'approved' ELSE 'declined' END AS status,
      coalesce(max(e.description), '') AS note, min(e.created_at) AS created_at
    FROM public.custom_events e
    WHERE public.leave_admin_access() AND e.team_kind = 'leave'
    GROUP BY e.series_id
  ),
  base AS (
    -- The leave year each request is counted in: the one shown, or (a pending request in another year) its own.
    SELECT s.*, y.ys AS year_start
    FROM series s, yr,
      LATERAL (SELECT CASE WHEN s.start_date <= (yr.ys + interval '1 year' - interval '1 day')::date AND s.end_date >= yr.ys
                           THEN yr.ys ELSE public.leave_year_start(s.start_date) END AS ys) y
    WHERE (s.start_date <= (yr.ys + interval '1 year' - interval '1 day')::date AND s.end_date >= yr.ys)
       OR s.status = 'pending'
  ),
  days AS (
    SELECT b.*, (SELECT coalesce(sum(public.leave_working_days(e.date, e.end_date, b.year_start,
                                    (b.year_start + interval '1 year' - interval '1 day')::date)), 0)::int
                 FROM public.custom_events e WHERE e.series_id = b.series_id AND e.team_kind = 'leave') AS days
    FROM base b
  ),
  counted AS (
    SELECT d.*,
      -- Unpaid days go to approved leave first, in date order (as the tracker counts). A pending request is shown
      -- as if approved next: after all of the person's approved leave and their earlier pending requests.
      CASE WHEN d.status = 'pending'
        THEN coalesce(sum(CASE WHEN d.status = 'approved' THEN d.days ELSE 0 END)
               OVER (PARTITION BY coalesce(d.owner_id::text, lower(trim(d.person_name))), d.year_start), 0)
           + coalesce(sum(CASE WHEN d.status = 'pending' THEN d.days ELSE 0 END)
               OVER (PARTITION BY coalesce(d.owner_id::text, lower(trim(d.person_name))), d.year_start
                     ORDER BY d.start_date, d.created_at ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)
        ELSE coalesce(sum(CASE WHEN d.status = 'approved' THEN d.days ELSE 0 END)
               OVER (PARTITION BY coalesce(d.owner_id::text, lower(trim(d.person_name))), d.year_start
                     ORDER BY d.start_date, d.created_at ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)
      END::int AS before
    FROM days d
  )
  SELECT c.id, c.owner_id, c.person_name, c.start_date, c.end_date, c.status, c.note, c.revision, c.days,
         CASE WHEN c.status = 'declined' THEN 0 ELSE least(c.days, greatest(0, 5 - c.before)) END,
         CASE WHEN c.status = 'declined' THEN 0 ELSE c.days - least(c.days, greatest(0, 5 - c.before)) END,
         c.created_at
  FROM counted c
  ORDER BY c.start_date DESC, c.person_name
$$;

CREATE OR REPLACE FUNCTION public.leave_tracker(p_on date DEFAULT current_date)
RETURNS TABLE (owner_id uuid, person_name text, year_start date, year_end date, approved_days integer,
               pending_days integer, unpaid_used integer, unpaid_left integer, paid_days integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH yr AS (SELECT public.leave_year_start(p_on) AS ys, (public.leave_year_start(p_on) + interval '1 year' - interval '1 day')::date AS ye),
  rows AS (
    -- One row per person: by their sign-in, or by name for leave an admin entered without one. Every row of a
    -- request counts (a moved multi-day request is saved as one row per day).
    SELECT (array_agg(e.owner_id) FILTER (WHERE e.owner_id IS NOT NULL))[1] AS owner_id, max(e.person_name) AS person_name,
      sum(CASE WHEN e.leave_status = 'approved' THEN public.leave_working_days(e.date, e.end_date, yr.ys, yr.ye) ELSE 0 END)::int AS approved_days,
      sum(CASE WHEN coalesce(e.leave_status, 'pending') = 'pending' THEN public.leave_working_days(e.date, e.end_date, yr.ys, yr.ye) ELSE 0 END)::int AS pending_days
    FROM public.custom_events e, yr
    WHERE e.team_kind = 'leave'
      AND e.date <= yr.ye AND coalesce(e.end_date, e.date) >= yr.ys
      AND (public.leave_admin_access() OR e.owner_id = auth.uid())
    GROUP BY coalesce(e.owner_id::text, lower(trim(e.person_name)))
  )
  SELECT r.owner_id, r.person_name, yr.ys, yr.ye, r.approved_days, r.pending_days,
         least(5, r.approved_days), greatest(0, 5 - r.approved_days), greatest(0, r.approved_days - 5)
  FROM rows r, yr
  ORDER BY r.person_name
$$;

CREATE OR REPLACE FUNCTION public.leave_preview(p_owner uuid, p_start date, p_end date, p_exclude text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  who uuid := coalesce(p_owner, auth.uid());
  skip text := (SELECT series_id FROM public.custom_events WHERE id = p_exclude);
  ys date; ye date; days int; before int;
  total int := 0; unpaid int := 0; left_after int := NULL;
BEGIN
  IF p_start IS NULL OR p_end IS NULL OR p_end < p_start OR p_end > p_start + 365 THEN RETURN NULL; END IF;
  IF who IS DISTINCT FROM auth.uid() AND NOT (public.can_review_leave() OR public.can_edit_events(auth.uid())) THEN
    RAISE EXCEPTION 'You can only see your own leave';
  END IF;
  ys := public.leave_year_start(p_start);
  WHILE ys <= p_end LOOP
    ye := (ys + interval '1 year' - interval '1 day')::date;
    days := public.leave_working_days(p_start, p_end, ys, ye);
    SELECT coalesce(sum(public.leave_working_days(e.date, e.end_date, ys, ye)), 0)::int INTO before
    FROM public.custom_events e
    WHERE e.team_kind = 'leave' AND e.owner_id = who
      AND e.leave_status IN ('approved', 'pending') AND e.series_id IS DISTINCT FROM skip
      AND e.date <= ye AND coalesce(e.end_date, e.date) >= ys;
    unpaid := unpaid + least(days, greatest(0, 5 - before));
    total := total + days;
    IF left_after IS NULL THEN left_after := greatest(0, 5 - before - days); END IF;
    ys := (ys + interval '1 year')::date;
  END LOOP;
  RETURN jsonb_build_object(
    'days', total, 'unpaid', unpaid, 'paid', total - unpaid,
    'unpaid_left_after', left_after, 'year_start', public.leave_year_start(p_start),
    'conferences', coalesce((SELECT jsonb_agg(jsonb_build_object('title', c.title, 'start', c.start_date, 'end', c.end_date))
                             FROM public.leave_conference_clash(p_start, p_end) c), '[]'::jsonb),
    'blocked', EXISTS (SELECT 1 FROM public.leave_conference_clash(p_start, p_end)) AND NOT public.can_edit_events(auth.uid()));
END $$;

REVOKE ALL ON FUNCTION public.leave_requests(date), public.leave_tracker(date), public.leave_preview(uuid, date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_requests(date), public.leave_tracker(date), public.leave_preview(uuid, date, date, text) TO authenticated;


-- ==================== 9. 20261214_03_workflow_automatic_tasks.sql ====================

-- Automatic tasks for small and medium events.
-- A workflow can be approved once for automatic tasks: from then on, every calendar event that uses it gets its
-- tasks as soon as it's in the calendar (no review per event). The approval belongs to the workflow's current
-- version: saving a change in the workflow editor means it has to be approved again (until then, events wait for
-- review as before). Only workflows for small or medium event types can be approved this way (the app checks).
-- Stored on the workflow as "auto": {rev, at, by}; it counts while auto.rev equals the workflow's rev.
-- Also approves the five workflows asked for in Dec 2026: Workshop Wednesday, Deep Dive, A-Teams,
-- Weekly Live Events (Fun with AI Friday) and Dale Direct (each at its current version).
-- Run in Supabase → SQL Editor. Safe to run again.

CREATE OR REPLACE FUNCTION public.cc_set_workflow_auto(p_id text, p_on boolean) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE current jsonb; next jsonb;
BEGIN
  IF NOT public.cc_is_admin() THEN RAISE EXCEPTION 'Only admins can approve workflows.'; END IF;
  SELECT value->'WF'->p_id INTO current FROM public.cc_settings WHERE key = 'eventref' FOR UPDATE;
  IF current IS NULL THEN RAISE EXCEPTION 'Workflow not found.'; END IF;
  next := CASE WHEN p_on
    THEN current || jsonb_build_object('auto', jsonb_build_object(
           'rev', coalesce((current->>'rev')::int, 0), 'at', now(), 'by', public.cc_by_label()))
    ELSE current - 'auto' END;
  UPDATE public.cc_settings SET value = jsonb_set(value, ARRAY['WF', p_id], next), updated_at = now()
  WHERE key = 'eventref';
  INSERT INTO public.cc_workflow_history (workflow, action, summary, previous, value, by_label, roles_before, roles_after)
  VALUES (p_id, 'save',
          CASE WHEN p_on THEN 'Approved for automatic tasks' ELSE 'Automatic tasks turned off (events wait for review)' END,
          current, next, public.cc_by_label(), public.cc_workflow_roles(p_id), public.cc_workflow_roles(p_id));
END;
$$;
REVOKE ALL ON FUNCTION public.cc_set_workflow_auto(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cc_set_workflow_auto(text, boolean) TO authenticated;

-- The five workflows asked for (only those that exist and aren't approved yet).
UPDATE public.cc_settings s
SET value = jsonb_set(s.value, '{WF}', s.value->'WF' || (
      SELECT coalesce(jsonb_object_agg(w.key, w.value || jsonb_build_object('auto', jsonb_build_object(
               'rev', coalesce((w.value->>'rev')::int, 0), 'at', now(), 'by', 'Command Centre (Dec 2026 set-up)'))), '{}')
      FROM jsonb_each(s.value->'WF') w
      WHERE w.key IN ('ww', 'dd', 'ateam', 'wle', 'dale') AND NOT (w.value ? 'auto'))),
    updated_at = now()
WHERE s.key = 'eventref';


COMMIT;

-- Check: what's in place now.
SELECT 'Workflows with automatic tasks' AS item,
       (SELECT string_agg(w.key, ', ' ORDER BY w.key) FROM public.cc_settings s, jsonb_each(s.value->'WF') w
         WHERE s.key = 'eventref' AND w.value ? 'auto') AS result
UNION ALL SELECT 'Email main tasks in workflows',
       (SELECT count(*)::text FROM public.cc_settings s, jsonb_each(s.value->'WF') w,
               jsonb_array_elements(w.value->'stages') st(v), jsonb_array_elements(st.v->'steps') sp(v)
         WHERE s.key = 'eventref' AND sp.v->>'id' IN (SELECT DISTINCT sp2.v->>'parent'
               FROM jsonb_array_elements(w.value->'stages') st2(v), jsonb_array_elements(st2.v->'steps') sp2(v)
               WHERE sp2.v ? 'parent'))
UNION ALL SELECT 'AI Fridays in 2027 (speaker set)',
       (SELECT count(*) || ' (' || count(*) FILTER (WHERE speaker = 'Andrew Wadsworth') || ')'
          FROM public.custom_events WHERE category = 'funwithai' AND date >= '2027-01-01')
UNION ALL SELECT 'Public holidays in 2027',
       (SELECT count(*)::text FROM public.custom_events WHERE category = 'holiday' AND date >= '2027-01-01' AND date < '2028-01-01')
UNION ALL SELECT 'Leave requests waiting',
       (SELECT count(DISTINCT series_id)::text FROM public.custom_events WHERE team_kind = 'leave' AND leave_status = 'pending');
