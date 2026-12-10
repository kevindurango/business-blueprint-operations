-- Workflow editor (Command Centre › Events & workflows › Workflows).
-- Admins can create, edit, copy, link and remove event workflows in the app instead of through SQL files.
-- Workflows stay where they were (cc_settings 'eventref' → WF and ETYPES); these functions are the only way the page
-- changes them, so every change is checked and logged:
--   * admins only;
--   * a save is refused if someone else saved the same workflow since it was opened (each workflow carries a "rev");
--   * every change is written to cc_workflow_history with the version before it (steps and roles), so it can be restored.
-- Projects already created from a workflow are never changed: a workflow is only read when a new project is approved.
-- Safe to re-run.

CREATE TABLE IF NOT EXISTS public.cc_workflow_history (
  id        bigserial PRIMARY KEY,
  workflow  text NOT NULL,
  action    text NOT NULL CHECK (action IN ('create', 'save', 'restore', 'delete', 'link')),
  summary   text NOT NULL DEFAULT '',
  previous  jsonb,          -- the workflow before the change (null when it was created)
  value     jsonb,          -- the workflow after the change (null when it was deleted)
  by_label  text NOT NULL DEFAULT '',
  at        timestamptz NOT NULL DEFAULT now()
);
-- Which role each step went to, before and after (step id → role id), so a restore puts the roles back too.
ALTER TABLE public.cc_workflow_history ADD COLUMN IF NOT EXISTS roles_before jsonb;
ALTER TABLE public.cc_workflow_history ADD COLUMN IF NOT EXISTS roles_after jsonb;

-- The roles of a workflow's steps as one object (step id → role id).
CREATE OR REPLACE FUNCTION public.cc_workflow_roles(p_id text) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(jsonb_object_agg(step_id, role_id), '{}'::jsonb) FROM public.cc_step_roles WHERE workflow = p_id;
$$;
REVOKE ALL ON FUNCTION public.cc_workflow_roles(text) FROM PUBLIC, anon;

-- Make a workflow's step roles exactly p_roles (step id → role id; steps not listed have no role).
CREATE OR REPLACE FUNCTION public.cc_apply_workflow_roles(p_id text, p_roles jsonb) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  DELETE FROM public.cc_step_roles WHERE workflow = p_id AND NOT (p_roles ? step_id AND coalesce(p_roles->>step_id, '') <> '');
  INSERT INTO public.cc_step_roles (workflow, step_id, role_id)
  SELECT p_id, r.key, r.value FROM jsonb_each_text(p_roles) r
  WHERE coalesce(r.value, '') <> '' AND EXISTS (SELECT 1 FROM public.cc_roles x WHERE x.id = r.value)
  ON CONFLICT (workflow, step_id) DO UPDATE SET role_id = excluded.role_id, updated_at = now();
$$;
REVOKE ALL ON FUNCTION public.cc_apply_workflow_roles(text, jsonb) FROM PUBLIC, anon;
CREATE INDEX IF NOT EXISTS cc_workflow_history_wf ON public.cc_workflow_history (workflow, at DESC);

ALTER TABLE public.cc_workflow_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cc_workflow_history_admin_read ON public.cc_workflow_history;
CREATE POLICY cc_workflow_history_admin_read ON public.cc_workflow_history FOR SELECT TO authenticated
  USING (public.cc_is_admin());
GRANT SELECT ON public.cc_workflow_history TO authenticated;

-- Basic shape check: a label, and stages of steps that each have an id, a title and a timing rule.
CREATE OR REPLACE FUNCTION public.cc_workflow_problem(p_wf jsonb) RETURNS text
  LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  st jsonb;
  sp jsonb;
  ids text[] := '{}';
BEGIN
  IF jsonb_typeof(p_wf) <> 'object' THEN RETURN 'The workflow is not in the expected format.'; END IF;
  IF coalesce(trim(p_wf->>'label'), '') = '' THEN RETURN 'Give the workflow a name.'; END IF;
  IF jsonb_typeof(p_wf->'stages') <> 'array' OR jsonb_array_length(p_wf->'stages') = 0 THEN
    RETURN 'Add at least one stage.';
  END IF;
  FOR st IN SELECT * FROM jsonb_array_elements(p_wf->'stages') LOOP
    IF coalesce(trim(st->>'name'), '') = '' THEN RETURN 'Every stage needs a name.'; END IF;
    IF jsonb_typeof(st->'steps') <> 'array' THEN RETURN 'Stage "' || (st->>'name') || '" has no steps list.'; END IF;
    FOR sp IN SELECT * FROM jsonb_array_elements(st->'steps') LOOP
      IF coalesce(sp->>'id', '') = '' OR coalesce(trim(sp->>'t'), '') = '' THEN
        RETURN 'Every step in "' || (st->>'name') || '" needs a title.';
      END IF;
      IF jsonb_typeof(sp->'when') <> 'object' OR coalesce(sp->'when'->>'k', '') = '' THEN
        RETURN 'Step "' || (sp->>'t') || '" needs a timing.';
      END IF;
      IF (sp->>'id') = ANY (ids) THEN RETURN 'Two steps share the id ' || (sp->>'id') || '.'; END IF;
      ids := ids || (sp->>'id');
    END LOOP;
  END LOOP;
  RETURN NULL;
END;
$$;

-- Create (p_base_rev = null) or save a workflow. Returns its new rev.
DROP FUNCTION IF EXISTS public.cc_save_workflow(text, jsonb, integer, text, text);
-- p_roles: step id → role id for every step (null: leave the roles as they are).
CREATE OR REPLACE FUNCTION public.cc_save_workflow(
  p_id text, p_workflow jsonb, p_base_rev integer, p_summary text DEFAULT '', p_copy_roles_from text DEFAULT NULL,
  p_roles jsonb DEFAULT NULL
) RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  current jsonb;
  problem text;
  new_rev integer;
  roles_before jsonb := public.cc_workflow_roles(p_id);
BEGIN
  IF NOT public.cc_is_admin() THEN RAISE EXCEPTION 'Only admins can change workflows.'; END IF;
  IF p_id !~ '^[a-z][a-z0-9_-]{1,39}$' THEN RAISE EXCEPTION 'That workflow id is not allowed.'; END IF;
  problem := public.cc_workflow_problem(p_workflow);
  IF problem IS NOT NULL THEN RAISE EXCEPTION '%', problem; END IF;

  SELECT value->'WF'->p_id INTO current FROM public.cc_settings WHERE key = 'eventref' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The event reference is missing.'; END IF;
  IF p_base_rev IS NULL AND current IS NOT NULL THEN
    RAISE EXCEPTION 'A workflow with that id already exists.';
  END IF;
  IF p_base_rev IS NOT NULL AND (current IS NULL OR coalesce((current->>'rev')::int, 0) <> p_base_rev) THEN
    RAISE EXCEPTION 'Someone else changed this workflow while you were editing it. Reload to see their version, then make your changes again.';
  END IF;

  new_rev := coalesce((current->>'rev')::int, 0) + 1;
  UPDATE public.cc_settings
  SET value = jsonb_set(value, ARRAY['WF', p_id], (p_workflow - 'rev') || jsonb_build_object('rev', new_rev, 'type', p_id)),
      updated_at = now()
  WHERE key = 'eventref';

  IF p_copy_roles_from IS NOT NULL THEN
    PERFORM public.cc_apply_workflow_roles(p_id, public.cc_workflow_roles(p_copy_roles_from));
  END IF;
  IF p_roles IS NOT NULL THEN PERFORM public.cc_apply_workflow_roles(p_id, p_roles); END IF;

  INSERT INTO public.cc_workflow_history (workflow, action, summary, previous, value, by_label, roles_before, roles_after)
  VALUES (p_id, CASE WHEN current IS NULL THEN 'create' ELSE 'save' END, left(coalesce(p_summary, ''), 500),
          current, (p_workflow - 'rev') || jsonb_build_object('rev', new_rev, 'type', p_id), public.cc_by_label(),
          roles_before, public.cc_workflow_roles(p_id));
  RETURN new_rev;
END;
$$;

-- Which workflow an event type uses (null: none).
CREATE OR REPLACE FUNCTION public.cc_set_type_workflow(p_type text, p_workflow text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  ref jsonb;
  before text;
BEGIN
  IF NOT public.cc_is_admin() THEN RAISE EXCEPTION 'Only admins can change workflows.'; END IF;
  SELECT value INTO ref FROM public.cc_settings WHERE key = 'eventref' FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(ref->'ETYPES') e WHERE e->>'id' = p_type) THEN
    RAISE EXCEPTION 'Unknown event type.';
  END IF;
  IF p_workflow IS NOT NULL AND NOT (ref->'WF') ? p_workflow THEN RAISE EXCEPTION 'Unknown workflow.'; END IF;
  SELECT e->>'wf' INTO before FROM jsonb_array_elements(ref->'ETYPES') e WHERE e->>'id' = p_type;
  UPDATE public.cc_settings
  SET value = jsonb_set(value, '{ETYPES}',
        (SELECT jsonb_agg(CASE WHEN e->>'id' = p_type THEN e || jsonb_build_object('wf', p_workflow) ELSE e END)
         FROM jsonb_array_elements(value->'ETYPES') e)),
      updated_at = now()
  WHERE key = 'eventref';
  INSERT INTO public.cc_workflow_history (workflow, action, summary, by_label)
  VALUES (coalesce(p_workflow, before, '-'), 'link',
          (SELECT e->>'label' FROM jsonb_array_elements(ref->'ETYPES') e WHERE e->>'id' = p_type)
            || CASE WHEN p_workflow IS NULL THEN ' no longer uses ' || coalesce(before, 'a workflow')
                    ELSE ' now uses ' || p_workflow END,
          public.cc_by_label());
END;
$$;

-- Put back the version of a workflow from before a change in the history.
CREATE OR REPLACE FUNCTION public.cc_restore_workflow(p_history_id bigint) RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  h public.cc_workflow_history;
  current jsonb;
  new_rev integer;
  roles_now jsonb;
BEGIN
  IF NOT public.cc_is_admin() THEN RAISE EXCEPTION 'Only admins can change workflows.'; END IF;
  SELECT * INTO h FROM public.cc_workflow_history WHERE id = p_history_id;
  IF NOT FOUND OR h.action NOT IN ('save', 'restore', 'delete') OR h.previous IS NULL THEN
    RAISE EXCEPTION 'There is no earlier version to restore for that change.';
  END IF;
  SELECT value->'WF'->h.workflow INTO current FROM public.cc_settings WHERE key = 'eventref' FOR UPDATE;
  new_rev := coalesce((current->>'rev')::int, 0) + 1;
  UPDATE public.cc_settings
  SET value = jsonb_set(value, ARRAY['WF', h.workflow], (h.previous - 'rev') || jsonb_build_object('rev', new_rev)),
      updated_at = now()
  WHERE key = 'eventref';
  roles_now := public.cc_workflow_roles(h.workflow);
  IF h.roles_before IS NOT NULL THEN PERFORM public.cc_apply_workflow_roles(h.workflow, h.roles_before); END IF;
  INSERT INTO public.cc_workflow_history (workflow, action, summary, previous, value, by_label, roles_before, roles_after)
  VALUES (h.workflow, 'restore', 'Restored the version from before ' || to_char(h.at AT TIME ZONE 'Asia/Manila', 'DD Mon YYYY HH24:MI'),
          current, (h.previous - 'rev') || jsonb_build_object('rev', new_rev), public.cc_by_label(),
          roles_now, public.cc_workflow_roles(h.workflow));
  RETURN new_rev;
END;
$$;

-- Remove a workflow that no event type uses.
CREATE OR REPLACE FUNCTION public.cc_delete_workflow(p_id text, p_base_rev integer) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  current jsonb;
  users text;
BEGIN
  IF NOT public.cc_is_admin() THEN RAISE EXCEPTION 'Only admins can change workflows.'; END IF;
  SELECT value->'WF'->p_id,
         (SELECT string_agg(e->>'label', ', ') FROM jsonb_array_elements(value->'ETYPES') e WHERE e->>'wf' = p_id)
    INTO current, users
  FROM public.cc_settings WHERE key = 'eventref' FOR UPDATE;
  IF current IS NULL THEN RAISE EXCEPTION 'That workflow no longer exists.'; END IF;
  IF users IS NOT NULL THEN RAISE EXCEPTION 'Still used by: %. Link those event types to another workflow first.', users; END IF;
  IF coalesce((current->>'rev')::int, 0) <> p_base_rev THEN
    RAISE EXCEPTION 'Someone else changed this workflow while you were looking at it. Reload and try again.';
  END IF;
  UPDATE public.cc_settings SET value = value #- ARRAY['WF', p_id], updated_at = now() WHERE key = 'eventref';
  INSERT INTO public.cc_workflow_history (workflow, action, summary, previous, by_label)
  VALUES (p_id, 'delete', 'Removed ' || (current->>'label'), current, public.cc_by_label());
END;
$$;

REVOKE ALL ON FUNCTION public.cc_save_workflow(text, jsonb, integer, text, text, jsonb), public.cc_set_type_workflow(text, text),
  public.cc_restore_workflow(bigint), public.cc_delete_workflow(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cc_save_workflow(text, jsonb, integer, text, text, jsonb), public.cc_set_type_workflow(text, text),
  public.cc_restore_workflow(bigint), public.cc_delete_workflow(text, integer) TO authenticated;

-- Check
SELECT count(*) AS workflow_changes_logged FROM public.cc_workflow_history;
