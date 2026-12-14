-- Follow-up to 20261216_zoom_2027_and_wealth_summit.sql:
--   * Wealth Building Summit uses ONE Zoom link for everyone (attendees, host and speakers), like every event:
--     the three steps that mentioned separate links are reworded.
--   * Jerson's one-off "Set up all 2027 Zoom meetings" task is due Mon 21 Dec 2026 (22 Dec is the first day of the
--     office closure).
-- Run in Supabase → SQL Editor after that file. Safe to run again. One self-contained block.

DO $fix$
DECLARE ref jsonb; before jsonb; i int; j int; st jsonb; newt text;
BEGIN
  SELECT value INTO ref FROM public.cc_settings WHERE key = 'eventref' FOR UPDATE;
  before := ref->'WF'->'wbs';
  IF before IS NOT NULL THEN
    FOR i IN 0 .. jsonb_array_length(before->'stages') - 1 LOOP
      FOR j IN 0 .. jsonb_array_length(before->'stages'->i->'steps') - 1 LOOP
        st := ref->'WF'->'wbs'->'stages'->i->'steps'->j;
        newt := CASE st->>'id'
          WHEN 'WBS06' THEN 'Create and share the one Zoom link for everyone (attendees, host and speakers), with breakout rooms'
          WHEN 'WBS11' THEN 'Schedule all emails in Ontraport with the Zoom link, test, then report'
          WHEN 'WBS15' THEN 'Zoom test: the Zoom link, breakout rooms, recording'
          ELSE NULL END;
        IF newt IS NOT NULL AND st->>'t' IS DISTINCT FROM newt THEN
          ref := jsonb_set(ref, ARRAY['WF', 'wbs', 'stages', i::text, 'steps', j::text, 't'], to_jsonb(newt));
        END IF;
        IF st->>'id' = 'WBSEM' AND st->>'desc' LIKE '%Zoom links%' THEN
          ref := jsonb_set(ref, ARRAY['WF', 'wbs', 'stages', i::text, 'steps', j::text, 'desc'],
                           to_jsonb(replace(st->>'desc', 'Zoom links', 'Zoom link')));
        END IF;
      END LOOP;
    END LOOP;
    IF ref->'WF'->'wbs' IS DISTINCT FROM before THEN
      ref := jsonb_set(ref, '{WF,wbs,rev}', to_jsonb(coalesce((before->>'rev')::int, 0) + 1));
      UPDATE public.cc_settings SET value = ref, updated_at = now() WHERE key = 'eventref';
      INSERT INTO public.cc_workflow_history (workflow, action, summary, previous, value, by_label, roles_before, roles_after)
      VALUES ('wbs', 'save', 'One Zoom link for everyone (attendees, host and speakers)', before, ref->'WF'->'wbs',
              'Command Centre', public.cc_workflow_roles('wbs'), public.cc_workflow_roles('wbs'));
    END IF;
  END IF;

  UPDATE public.cc_tasks SET due = '2026-12-21', original_due = '2026-12-21', updated_by = 'Command Centre'
  WHERE id = 'zoom-setup-2027' AND status <> 'done' AND due IS DISTINCT FROM '2026-12-21';
END
$fix$;

-- Check
SELECT st->>'id' AS step, st->>'t' AS title
FROM public.cc_settings s, jsonb_array_elements(s.value->'WF'->'wbs'->'stages') sg, jsonb_array_elements(sg->'steps') st
WHERE s.key = 'eventref' AND st->>'t' ILIKE '%zoom%'
UNION ALL SELECT 'Jerson''s task due', due::text FROM public.cc_tasks WHERE id = 'zoom-setup-2027';
