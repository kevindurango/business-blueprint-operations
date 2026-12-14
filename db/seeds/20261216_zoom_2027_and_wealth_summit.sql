-- Zoom set-up for 2027, and the Wealth Building Summit workflow (Dec 2026).
-- Run in Supabase → SQL Editor AFTER db/migrations/20261216_01_recurring_next_year.sql. Safe to run again.
-- One self-contained statement block (nothing is created and then used), so it runs as-is in the SQL editor.
--
-- ZOOM: Jerson (Development & Automation Specialist) sets up every Zoom meeting once a year; each workflow then
-- only double-checks it before the event. Wayne keeps his on-the-day testing and running steps.
--   1. One-off task for Jerson: set up all 2027 Zoom meetings, due Mon 21 Dec 2026 (last day before the closure).
--   2. Yearly repeating task (Development & Automation Specialist), due 1 December, for the next year.
--   3. The old "A-Team Zoom rooms for the year" repeating task (Wayne) is stopped; its open task is removed.
--   4. Double-check step "Double-check the Zoom set-up: correct date, time (Sydney), link, registration, recording"
--      (Development & Automation Specialist) in:
--        Workshop Wednesday, Dale Direct, A-Team: once a month, 14 days before the first session (new step);
--        Deep Dive (Fast Track now uses this workflow too): 14 days before (new step);
--        Weekly Live Events: the existing "Schedule & create Zoom meetings…" step renamed and moved from Irvin's
--          role to Jerson's (timing and Wayne's step that waits for it kept);
--        Conference (in-person): the existing "Zoom prep" renamed and moved from Wayne's role to Jerson's (90 days).
--      Open 2027 tasks already made from the two renamed steps are renamed and reassigned too (if not started).
--      No "waits for" links are added. International Conference, Masters Retreat and NZ Sales Tour are unchanged.
--      Workflows approved for automatic tasks stay approved (this change was asked for), and the app adds the new
--      double-check to the 2027 projects it already created (dates still to come only).
-- WEALTH BUILDING SUMMIT: the workflow is replaced by the Dec 2026 draft (5 stages, 24 steps, by role), with its
--   emails as one main task for Kevin (banners: Albert; copy: Lyn; Ontraport: Kevin).
-- Projects already created are not changed by the workflow edits (December 2026 projects stay as they are).

DO $zoom$
DECLARE
  ref jsonb;
  orig jsonb;
  dc constant text := 'Double-check the Zoom set-up: correct date, time (Sydney), link, registration, recording';
  ds constant text := 'Jerson set up every Zoom meeting for the year in December. Check this one before anything goes out: the date, start and end time (Sydney time), the one Zoom link everyone uses (attendees, host and speakers), registration and recording. Fix anything that''s wrong.';
  w text; sid text; st jsonb; i int; j int;
  changed text[] := '{}';
  jerson uuid;
BEGIN
  SELECT value INTO ref FROM public.cc_settings WHERE key = 'eventref' FOR UPDATE;
  IF ref IS NULL THEN RAISE EXCEPTION 'The event reference is missing.'; END IF;
  orig := ref->'WF';

  -- ---------- New double-check steps (appended, only if missing) ----------
  -- Workshop Wednesday and A-Team: in their "Month set-up" stage (stage 1).
  FOR w, sid IN SELECT * FROM (VALUES ('ww', 'WSZ1'), ('ateam', 'ATZ1')) v LOOP
    CONTINUE WHEN ref->'WF'->w IS NULL OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(ref->'WF'->w->'stages') sg, jsonb_array_elements(sg->'steps') x WHERE x->>'id' = sid);
    ref := jsonb_set(ref, ARRAY['WF', w, 'stages', '0', 'steps'], (ref->'WF'->w->'stages'->0->'steps') || jsonb_build_array(
      jsonb_build_object('id', sid, 't', dc, 'desc', ds, 'when', jsonb_build_object('k', 'first', 'd', 14),
                         'owner', 'Development & Automation Specialist', 'src', 'Zoom set-up for 2027 (Dec 2026)')));
  END LOOP;
  -- Deep Dive: 14 days before, in its promotion stage (stage 2).
  IF ref->'WF'->'dd' IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(ref->'WF'->'dd'->'stages') sg, jsonb_array_elements(sg->'steps') x WHERE x->>'id' = 'DDZ1') THEN
    ref := jsonb_set(ref, '{WF,dd,stages,1,steps}', (ref->'WF'->'dd'->'stages'->1->'steps') || jsonb_build_array(
      jsonb_build_object('id', 'DDZ1', 't', dc, 'desc', ds, 'when', jsonb_build_object('k', 'before', 'd', 14),
                         'owner', 'Development & Automation Specialist', 'src', 'Zoom set-up for 2027 (Dec 2026)')));
  END IF;
  -- Dale Direct has only a per-session stage: a once-a-month stage is added for the check (at the end, so the
  -- existing projects' stages keep their places).
  IF ref->'WF'->'dale' IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(ref->'WF'->'dale'->'stages') sg, jsonb_array_elements(sg->'steps') x WHERE x->>'id' = 'DLZ1') THEN
    ref := jsonb_set(ref, '{WF,dale,stages}', (ref->'WF'->'dale'->'stages') || jsonb_build_array(jsonb_build_object(
      'name', 'Month set-up: Zoom check', 'scope', 'month', 'steps', jsonb_build_array(
        jsonb_build_object('id', 'DLZ1', 't', dc, 'desc', ds, 'when', jsonb_build_object('k', 'first', 'd', 14),
                           'owner', 'Development & Automation Specialist', 'src', 'Zoom set-up for 2027 (Dec 2026)')))));
  END IF;

  -- ---------- Renamed steps (Weekly Live Events WL02, Conference C09) ----------
  FOR w, sid IN SELECT * FROM (VALUES ('wle', 'WL02'), ('conf', 'C09')) v LOOP
    CONTINUE WHEN ref->'WF'->w IS NULL;
    FOR i IN 0 .. jsonb_array_length(ref->'WF'->w->'stages') - 1 LOOP
      FOR j IN 0 .. jsonb_array_length(ref->'WF'->w->'stages'->i->'steps') - 1 LOOP
        st := ref->'WF'->w->'stages'->i->'steps'->j;
        IF st->>'id' = sid AND st->>'t' IS DISTINCT FROM dc THEN
          ref := jsonb_set(ref, ARRAY['WF', w, 'stages', i::text, 'steps', j::text],
                           st || jsonb_build_object('t', dc, 'desc', ds, 'owner', 'Development & Automation Specialist'));
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;

  -- ---------- Fast Track follows the Deep Dive workflow ----------
  ref := jsonb_set(ref, '{ETYPES}', (
    SELECT jsonb_agg(CASE WHEN e->>'id' = 'ft' AND e->>'wf' IS NULL THEN e || '{"wf": "dd"}'::jsonb ELSE e END ORDER BY o)
    FROM jsonb_array_elements(ref->'ETYPES') WITH ORDINALITY t(e, o)));

  -- ---------- Wealth Building Summit: the Dec 2026 draft ----------
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(ref->'WF'->'wbs'->'stages') sg, jsonb_array_elements(sg->'steps') x
                 WHERE x->>'id' = 'WBS24') THEN
    ref := jsonb_set(ref, '{WF,wbs}', coalesce(ref->'WF'->'wbs', '{}') - 'stages' - 'gates' || $wbs${
 "label": "Wealth Building Summit",
 "type": "wbs",
 "notes": ["Draft workflow (Dec 2026): an online summit between a Deep Dive and a Conference, 2 to 3 days of finance, investing and wealth sessions, with a 60-day lead time."],
 "stages": [
  {"name": "60 days out: plan and set up", "steps": [
   {"id": "WBS01", "t": "Speakers list: finance, investing and wealth topics", "when": {"k": "before", "d": 60}, "owner": "Team Leader & Project Manager"},
   {"id": "WBS02", "t": "Confirm speakers and session topics for each day", "when": {"k": "before", "d": 60}, "owner": "Management Assistant"},
   {"id": "WBS03", "t": "Summit theme and brand kit", "c": "GFX", "when": {"k": "before", "d": 60}, "owner": "Graphic Designer"},
   {"id": "WBS04", "t": "Registration form in Ontraport", "when": {"k": "before", "d": 60}, "owner": "Development & Automation Specialist"},
   {"id": "WBS05", "t": "Set up the event in Zoom: one session per summit day, registration linked", "when": {"k": "before", "d": 60}, "owner": "Development & Automation Specialist"},
   {"id": "WBS06", "t": "Create and share the one Zoom link for everyone (attendees, host and speakers), with breakout rooms", "when": {"k": "before", "d": 60}, "after": ["WBS05"], "owner": "Development & Automation Specialist"}
  ]},
  {"name": "45 days out: build the promotion", "steps": [
   {"id": "WBS07", "t": "Speaker bios and session descriptions for the website", "when": {"k": "before", "d": 45}, "owner": "Management Assistant"},
   {"id": "WBS08", "t": "Landing page with the day-by-day agenda", "when": {"k": "before", "d": 45}, "owner": "Web & Infrastructure Developer"},
   {"id": "WBSEM", "t": "Emails: Wealth Building Summit emails", "c": "EML", "when": {"k": "before", "d": 45}, "owner": "CRM & Automations Champion", "desc": "Main task for the summit's emails. Albert makes the banners, Lyn writes the copy, then Kevin schedules them in Ontraport with the Zoom link. It is done by itself once all its steps are done."},
   {"id": "WBS09", "t": "Main banner, email banners, holding slides", "c": "GFX", "when": {"k": "before", "d": 45}, "owner": "Graphic Designer", "parent": "WBSEM"},
   {"id": "WBS10", "t": "All email copy: promo (30, 14, 7 and 3 days out), confirmation, reminders", "c": "EML", "when": {"k": "before", "d": 45}, "owner": "Member Communications Officer", "parent": "WBSEM"},
   {"id": "WBS11", "t": "Schedule all emails in Ontraport with the Zoom link, test, then report", "c": "EML", "when": {"k": "before", "d": 45}, "after": ["WBS10"], "owner": "CRM & Automations Champion", "parent": "WBSEM"}
  ]},
  {"name": "30 to 3 days out: sell and prepare", "steps": [
   {"id": "WBS12", "t": "Social posts weekly, plus a speaker reveal", "when": {"k": "before", "d": 30}, "owner": "Multimedia Coordinator & Photographer", "desc": "With the Video Editor (Jeff)."},
   {"id": "WBS13", "t": "Confirmation calls and unregistered member chase-up", "when": {"k": "before", "d": 14}, "owner": "Member Concierge"},
   {"id": "WBS14", "t": "Collect speaker slides and handouts", "when": {"k": "before", "d": 21}, "owner": "Management Assistant"},
   {"id": "WBS15", "t": "Zoom test: the Zoom link, breakout rooms, recording", "when": {"k": "before", "d": 7}, "owner": "Outbound Connections & Support Officer"}
  ]},
  {"name": "Each summit day: run the sessions", "steps": [
   {"id": "WBS16", "t": "Speaker check-in: send their Zoom link, confirm handouts", "when": {"k": "before", "d": 1}, "owner": "Management Assistant", "desc": "The day before each summit day."},
   {"id": "WBS17", "t": "Zoom studio support and recording", "when": {"k": "day"}, "owner": "Outbound Connections & Support Officer", "desc": "Each summit day."},
   {"id": "WBS18", "t": "Support inbox and Facebook group monitor", "when": {"k": "day"}, "owner": "Member Communications Officer", "desc": "Each summit day."},
   {"id": "WBS19", "t": "Dialpad member support", "when": {"k": "day"}, "owner": "Member Concierge", "desc": "Each summit day."},
   {"id": "WBS20", "t": "Live social posting", "when": {"k": "day"}, "owner": "Multimedia Coordinator & Photographer", "desc": "Each summit day."}
  ]},
  {"name": "After: wrap up", "steps": [
   {"id": "WBS21", "t": "Edit recordings and upload them", "when": {"k": "after", "d": 3}, "owner": "Video Editor"},
   {"id": "WBS22", "t": "Recordings and transcripts on the members' website", "when": {"k": "after", "d": 5}, "owner": "Web & Infrastructure Developer"},
   {"id": "WBS23", "t": "Thank-you and recordings to speakers", "when": {"k": "after", "d": 5}, "owner": "Management Assistant"},
   {"id": "WBS24", "t": "Recap post", "when": {"k": "after", "d": 7}, "owner": "Multimedia Coordinator & Photographer"}
  ]}
 ]
}$wbs$::jsonb);
  END IF;

  -- ---------- Save: new revision + history; automatic-task approvals kept ----------
  FOR w IN SELECT k FROM jsonb_object_keys(ref->'WF') k LOOP
    CONTINUE WHEN (ref->'WF'->w) - 'rev' - 'auto' = coalesce(orig->w, '{}') - 'rev' - 'auto';
    ref := jsonb_set(ref, ARRAY['WF', w], ((ref->'WF'->w) - 'rev')
      || jsonb_build_object('rev', coalesce((orig->w->>'rev')::int, 0) + 1)
      || CASE WHEN orig->w ? 'auto' AND (orig->w->'auto'->>'rev')::int = coalesce((orig->w->>'rev')::int, 0)
              THEN jsonb_build_object('auto', (orig->w->'auto') || jsonb_build_object('rev', coalesce((orig->w->>'rev')::int, 0) + 1))
              ELSE '{}'::jsonb END);
    INSERT INTO public.cc_workflow_history (workflow, action, summary, previous, value, by_label, roles_before, roles_after)
    VALUES (w, 'save', CASE WHEN w = 'wbs' THEN 'Wealth Building Summit: Dec 2026 draft workflow'
                            ELSE 'Zoom for 2027: one yearly set-up by Jerson, a double-check before each event' END,
            orig->w, ref->'WF'->w, 'Command Centre', public.cc_workflow_roles(w), public.cc_workflow_roles(w));
    changed := changed || w;
  END LOOP;
  -- The five workflows approved for automatic tasks stay approved at their current version (the clean-up of
  -- 15 Dec, which took a step out of Workshop Wednesday, had left its approval behind its version).
  FOR w IN SELECT unnest(ARRAY['ww', 'dd', 'ateam', 'wle', 'dale']) LOOP
    IF ref->'WF'->w ? 'auto' AND (ref->'WF'->w->'auto'->>'rev')::int IS DISTINCT FROM coalesce((ref->'WF'->w->>'rev')::int, 0) THEN
      ref := jsonb_set(ref, ARRAY['WF', w, 'auto', 'rev'], to_jsonb(coalesce((ref->'WF'->w->>'rev')::int, 0)));
      changed := changed || (w || ' (approval)');
    END IF;
  END LOOP;
  UPDATE public.cc_settings SET value = ref, updated_at = now() WHERE key = 'eventref';

  -- ---------- Roles of the steps ----------
  INSERT INTO public.cc_step_roles (workflow, step_id, role_id)
  SELECT v.w, v.s, 'special-projects' FROM (VALUES ('ww', 'WSZ1'), ('ateam', 'ATZ1'), ('dd', 'DDZ1'), ('dale', 'DLZ1'),
                                                  ('wle', 'WL02'), ('conf', 'C09')) v(w, s)
  WHERE ref->'WF' ? v.w
  ON CONFLICT (workflow, step_id) DO UPDATE SET role_id = excluded.role_id, updated_at = now();
  DELETE FROM public.cc_step_roles WHERE workflow = 'wbs' AND step_id NOT LIKE 'WBS%';
  INSERT INTO public.cc_step_roles (workflow, step_id, role_id)
  SELECT 'wbs', v.s, v.r FROM (VALUES
    ('WBS01', 'team-leader'), ('WBS02', 'management-assistant'), ('WBS03', 'graphic-designer'),
    ('WBS04', 'special-projects'), ('WBS05', 'special-projects'), ('WBS06', 'special-projects'),
    ('WBS07', 'management-assistant'), ('WBS08', 'tech-infrastructure'), ('WBSEM', 'crm-automations'),
    ('WBS09', 'graphic-designer'), ('WBS10', 'member-comms'), ('WBS11', 'crm-automations'),
    ('WBS12', 'content-coordinator'), ('WBS13', 'member-concierge'), ('WBS14', 'management-assistant'),
    ('WBS15', 'outbound-support'), ('WBS16', 'management-assistant'), ('WBS17', 'outbound-support'),
    ('WBS18', 'member-comms'), ('WBS19', 'member-concierge'), ('WBS20', 'content-coordinator'),
    ('WBS21', 'video-editor'), ('WBS22', 'tech-infrastructure'), ('WBS23', 'management-assistant'),
    ('WBS24', 'content-coordinator')) v(s, r)
  WHERE EXISTS (SELECT 1 FROM public.cc_roles WHERE id = v.r)
  ON CONFLICT (workflow, step_id) DO UPDATE SET role_id = excluded.role_id, updated_at = now();

  -- ---------- Open 2027 tasks from the two renamed steps ----------
  SELECT person_id INTO jerson FROM public.cc_roles WHERE id = 'special-projects';
  UPDATE public.cc_tasks t
  SET title = dc, description = ds, person_id = coalesce(jerson, t.person_id),
      owner_role = 'Development & Automation Specialist', updated_by = 'Command Centre'
  FROM public.cc_projects p
  WHERE p.id = t.project_id AND (p.event->>'start') >= '2027-01-01'
    AND (t.id ~ '-WL02$' AND p.workflow = 'wle' OR t.id ~ '-C09$' AND p.workflow = 'conf')
    AND NOT t.removed AND t.status = 'not_started' AND t.title IS DISTINCT FROM dc;

  -- ---------- Repeating tasks ----------
  UPDATE public.cc_recurring SET active = false, updated_at = now()
  WHERE (id = 'ateam-zoom-rooms' OR title ILIKE 'A-Team Zoom rooms for the year%') AND active;
  UPDATE public.cc_tasks SET removed = true, removed_at = now(), removed_by = 'Zoom set-up moved to Jerson (Dec 2026)'
  WHERE NOT removed AND status <> 'done'
    AND recurring_id IN (SELECT id FROM public.cc_recurring WHERE id = 'ateam-zoom-rooms' OR title ILIKE 'A-Team Zoom rooms for the year%');
  INSERT INTO public.cc_recurring (id, title, description, role_id, priority, cadence, anchor, lead_days, created_by)
  VALUES ('zoom-setup-yearly',
          'Set up all {next_year} Zoom meetings: Workshop Wednesday, Dale Direct, Fun with AI Friday, Deep Dive, A-Team, Conference (in-person)',
          'Use the {next_year} dates in the calendar. For each event, set the correct date, start and end time (Sydney time), registration and recording, and create one Zoom link for everyone. Put the link where the workflows and emails can find it.',
          'special-projects', 'high', 'annual', '2027-12-01', 0, 'Command Centre')
  ON CONFLICT (id) DO NOTHING;

  -- ---------- One-off task for this year ----------
  INSERT INTO public.cc_tasks (id, title, description, person_id, due, original_due, priority, source, owner_role, rule, updated_by)
  VALUES ('zoom-setup-2027',
          'Set up all 2027 Zoom meetings: Workshop Wednesday, Dale Direct, Fun with AI Friday, Deep Dive, A-Team, Conference (in-person)',
          'Use the 2027 dates in the calendar. For each event, set the correct date, start and end time (Sydney time), registration and recording, and create one Zoom link for everyone. Put the link where the workflows and emails can find it. Reference times (Sydney): Deep Dive 9:00 AM–12:00 PM; Workshop Wednesday 10:00–11:30 AM; Fun with AI Friday 10:00–11:30 AM (to be confirmed).',
          jerson, '2026-12-21', '2026-12-21', 'high', 'admin', 'Development & Automation Specialist', '', 'Command Centre')
  ON CONFLICT (id) DO NOTHING;

  RAISE NOTICE 'Workflows changed: %', CASE WHEN cardinality(changed) = 0 THEN 'none (already done)' ELSE array_to_string(changed, ', ') END;
END
$zoom$;

-- Check
SELECT w.key AS workflow, st->>'id' AS step, st->'when' AS timing,
       (SELECT role_id FROM public.cc_step_roles r WHERE r.workflow = w.key AND r.step_id = st->>'id') AS role
FROM public.cc_settings s, jsonb_each(s.value->'WF') w, jsonb_array_elements(w.value->'stages') sg, jsonb_array_elements(sg->'steps') st
WHERE s.key = 'eventref' AND st->>'t' LIKE 'Double-check the Zoom set-up%'
UNION ALL SELECT 'wbs', count(*)::text || ' steps', NULL, NULL
FROM public.cc_settings s, jsonb_array_elements(s.value->'WF'->'wbs'->'stages') sg, jsonb_array_elements(sg->'steps') st
WHERE s.key = 'eventref'
ORDER BY 1, 2;
