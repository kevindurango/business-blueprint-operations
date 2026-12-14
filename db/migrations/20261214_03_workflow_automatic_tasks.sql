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
