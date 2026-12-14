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
