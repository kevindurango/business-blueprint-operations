-- Work references on tasks: when doing or finishing a task, the assignee (or an admin) can attach a link, a note
-- or a file (a document, image, spreadsheet...) as a record of the work. Builds on cc_task_evidence (which
-- workflow steps already use for required evidence) and adds files, kept in a private Storage bucket.
--
-- Who sees a task's references: admins, the task's assignee, and the people whose steps wait for it (same as
-- before). Files follow the same rule: they're private and are opened through short-lived signed links.
-- Restricted tasks stay admins only. Run once in Supabase → SQL Editor; safe to run again.

-- ---------- Files on references ----------
ALTER TABLE public.cc_task_evidence ADD COLUMN IF NOT EXISTS file_path text;
ALTER TABLE public.cc_task_evidence ADD COLUMN IF NOT EXISTS file_name text;
ALTER TABLE public.cc_task_evidence ADD COLUMN IF NOT EXISTS file_size bigint;
ALTER TABLE public.cc_task_evidence ADD COLUMN IF NOT EXISTS file_type text;
ALTER TABLE public.cc_task_evidence DROP CONSTRAINT IF EXISTS cc_task_evidence_check;
ALTER TABLE public.cc_task_evidence DROP CONSTRAINT IF EXISTS cc_task_evidence_has_content;
ALTER TABLE public.cc_task_evidence ADD CONSTRAINT cc_task_evidence_has_content
  CHECK (coalesce(length(trim(url)), 0) > 0 OR coalesce(length(trim(note)), 0) > 0 OR file_path IS NOT NULL);
ALTER TABLE public.cc_task_evidence DROP CONSTRAINT IF EXISTS cc_task_evidence_file_check;
ALTER TABLE public.cc_task_evidence ADD CONSTRAINT cc_task_evidence_file_check
  CHECK (file_path IS NULL OR (file_path LIKE task_id || '/%' AND length(file_path) <= 500
         AND length(coalesce(file_name, '')) BETWEEN 1 AND 200));

-- Private bucket, 25 MB per file.
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('cc-task-files', 'cc-task-files', false, 26214400)
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit;

-- ---------- Who may read / add ----------
-- Can the signed-in person see this task's references? (Mirrors the cc_task_evidence read policies.)
CREATE OR REPLACE FUNCTION public.cc_can_see_task_refs(p_task text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.cc_is_admin() OR (public.cc_my_person() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.cc_tasks t WHERE t.id = p_task AND NOT t.removed AND NOT t.restricted
            AND t.person_id = public.cc_my_person())
    OR EXISTS (SELECT 1 FROM public.cc_task_deps d JOIN public.cc_tasks n ON n.id = d.task_id
               WHERE d.depends_on = p_task AND NOT n.removed AND NOT n.restricted
                 AND n.person_id = public.cc_my_person())))
$$;

-- Can the signed-in person add references to this task? (Its assignee, or an admin.)
CREATE OR REPLACE FUNCTION public.cc_can_edit_task(p_task text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.cc_is_admin() OR (public.cc_my_person() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.cc_tasks t WHERE t.id = p_task AND NOT t.removed AND NOT t.restricted
      AND t.person_id = public.cc_my_person()))
$$;

REVOKE ALL ON FUNCTION public.cc_can_see_task_refs(text), public.cc_can_edit_task(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cc_can_see_task_refs(text), public.cc_can_edit_task(text) TO authenticated;

-- Files are stored as <task id>/<random>-<file name>.
DROP POLICY IF EXISTS cc_task_files_read ON storage.objects;
CREATE POLICY cc_task_files_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'cc-task-files' AND public.cc_can_see_task_refs(split_part(name, '/', 1)));
DROP POLICY IF EXISTS cc_task_files_add ON storage.objects;
CREATE POLICY cc_task_files_add ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'cc-task-files' AND public.cc_can_edit_task(split_part(name, '/', 1)));
-- Delete: an admin, or whoever uploaded it.
DROP POLICY IF EXISTS cc_task_files_remove ON storage.objects;
CREATE POLICY cc_task_files_remove ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'cc-task-files' AND (public.cc_is_admin() OR owner_id = auth.uid()::text));

-- ---------- Add a reference (link, note and/or file) ----------
CREATE OR REPLACE FUNCTION public.cc_add_task_ref(p_task text, p_url text, p_note text,
  p_file_path text DEFAULT NULL, p_file_name text DEFAULT NULL, p_file_size bigint DEFAULT NULL,
  p_file_type text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE who text := public.cc_by_label(); u text := nullif(trim(coalesce(p_url, '')), '');
  n text := nullif(trim(coalesce(p_note, '')), ''); fp text := nullif(trim(coalesce(p_file_path, '')), '');
  parts text[] := '{}';
BEGIN
  PERFORM public.cc_assert_task(p_task);
  IF u IS NULL AND n IS NULL AND fp IS NULL THEN RAISE EXCEPTION 'Add a link, a note or a file'; END IF;
  IF u IS NOT NULL AND u !~* '^https?://' THEN RAISE EXCEPTION 'Links start with https://'; END IF;
  IF fp IS NOT NULL THEN
    IF fp NOT LIKE p_task || '/%' THEN RAISE EXCEPTION 'That file belongs to another task'; END IF;
    IF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'cc-task-files' AND name = fp) THEN
      RAISE EXCEPTION 'The file did not finish uploading. Try again.';
    END IF;
  END IF;
  INSERT INTO public.cc_task_evidence (task_id, url, note, by_label, file_path, file_name, file_size, file_type)
  VALUES (p_task, left(u, 2000), left(n, 4000), who, fp,
          CASE WHEN fp IS NOT NULL THEN left(coalesce(nullif(trim(p_file_name), ''), 'file'), 200) END,
          CASE WHEN fp IS NOT NULL THEN p_file_size END, CASE WHEN fp IS NOT NULL THEN left(p_file_type, 200) END);
  IF u IS NOT NULL THEN parts := parts || 'link'::text; END IF;
  IF fp IS NOT NULL THEN parts := parts || ('file "' || left(coalesce(p_file_name, 'file'), 80) || '"'); END IF;
  IF n IS NOT NULL THEN parts := parts || 'note'::text; END IF;
  INSERT INTO public.cc_activity (task_id, text, by_label, as_admin)
  VALUES (p_task, 'Added a work reference: ' || array_to_string(parts, ', '), who, public.cc_is_admin());
END $$;

-- The old link/note-only entry point now goes through the new one.
CREATE OR REPLACE FUNCTION public.cc_add_task_evidence(p_task text, p_url text, p_note text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT public.cc_add_task_ref(p_task, p_url, p_note)
$$;

-- ---------- Remove a reference ----------
-- Whoever added it (while it's still their task) or an admin. Returns the file's path so the app can delete it.
CREATE OR REPLACE FUNCTION public.cc_remove_task_ref(p_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE e public.cc_task_evidence; who text := public.cc_by_label();
BEGIN
  SELECT * INTO e FROM public.cc_task_evidence WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Reference not found'; END IF;
  IF NOT public.cc_is_admin() AND (e.by_user IS DISTINCT FROM auth.uid() OR NOT public.cc_can_edit_task(e.task_id)) THEN
    RAISE EXCEPTION 'You can only remove references you added.';
  END IF;
  DELETE FROM public.cc_task_evidence WHERE id = p_id;
  INSERT INTO public.cc_activity (task_id, text, by_label, as_admin)
  VALUES (e.task_id, 'Removed a work reference' || CASE WHEN e.file_name IS NOT NULL THEN ' (file "' || left(e.file_name, 80) || '")' ELSE '' END,
          who, public.cc_is_admin());
  RETURN e.file_path;
END $$;

REVOKE ALL ON FUNCTION public.cc_add_task_ref(text,text,text,text,text,bigint,text), public.cc_remove_task_ref(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cc_add_task_ref(text,text,text,text,text,bigint,text), public.cc_remove_task_ref(uuid)
  TO authenticated;

-- ---------- A file counts as a link for required evidence ----------
CREATE OR REPLACE FUNCTION public.cc_set_task_status(p_task text, p_status text, p_reason text DEFAULT '')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.cc_tasks; who text := public.cc_by_label(); txt text; me uuid := public.cc_my_person();
  is_admin boolean := public.cc_is_admin(); locked boolean; waiting text; missing boolean := false;
BEGIN
  t := public.cc_assert_task(p_task);
  IF p_status NOT IN ('not_started','in_progress','blocked','done') THEN RAISE EXCEPTION 'Unknown status'; END IF;
  IF p_status = 'blocked' AND length(trim(coalesce(p_reason,''))) = 0 THEN RAISE EXCEPTION 'Say what is blocking it'; END IF;
  IF t.status = p_status AND p_status <> 'blocked' THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM public.cc_tasks WHERE parent_id = p_task AND NOT removed) AND NOT is_admin THEN
    RAISE EXCEPTION 'This task follows its steps.';
  END IF;
  -- Locked: the team can't start, block or complete it; an admin can, recorded as an override.
  locked := p_status <> 'not_started' AND public.cc_task_locked(p_task);
  IF locked THEN
    waiting := public.cc_task_waiting_text(p_task);
    IF NOT is_admin THEN
      IF EXISTS (SELECT 1 FROM public.cc_task_gates tg JOIN public.cc_gates g ON g.id = tg.gate_id
                 WHERE tg.task_id = p_task AND g.status <> 'confirmed') THEN
        RAISE EXCEPTION 'This task is waiting for %', waiting;
      END IF;
      RAISE EXCEPTION 'This task is waiting for a previous step: %', waiting;
    END IF;
  END IF;
  -- Evidence required before done.
  IF p_status = 'done' AND t.evidence IS NOT NULL THEN
    missing := NOT EXISTS (SELECT 1 FROM public.cc_task_evidence e WHERE e.task_id = p_task
      AND ((t.evidence IN ('link','any') AND (coalesce(length(trim(e.url)), 0) > 0 OR e.file_path IS NOT NULL))
        OR (t.evidence IN ('note','any') AND coalesce(length(trim(e.note)), 0) > 0)));
    IF missing AND NOT is_admin THEN
      RAISE EXCEPTION 'Add the required % before marking this done.',
        CASE t.evidence WHEN 'link' THEN 'link or file' WHEN 'note' THEN 'note' ELSE 'link, file or note' END;
    END IF;
  END IF;
  UPDATE public.cc_tasks SET
    status = p_status,
    blocked_reason = CASE WHEN p_status = 'blocked' THEN left(trim(p_reason), 1000) ELSE '' END,
    completed_at = CASE WHEN p_status = 'done' THEN now() ELSE NULL END,
    completed_by = CASE WHEN p_status = 'done' THEN who ELSE '' END,
    started_at = CASE WHEN p_status = 'in_progress' THEN coalesce(started_at, now()) ELSE started_at END,
    activated_at = CASE WHEN locked THEN coalesce(activated_at, now()) ELSE activated_at END,
    status_at = now(), updated_by = who
  WHERE id = p_task;
  txt := CASE p_status
    WHEN 'done' THEN CASE WHEN is_admin AND t.person_id IS DISTINCT FROM me AND t.person_id IS NOT NULL
                          THEN 'Marked done on ' || split_part((SELECT name FROM public.cc_people WHERE id = t.person_id), ' ', 1) || '''s behalf'
                          ELSE 'Marked done' END
    WHEN 'blocked' THEN 'Marked blocked: ' || left(trim(p_reason), 500)
    ELSE 'Status changed to ' || CASE p_status WHEN 'in_progress' THEN 'In progress' ELSE 'Not started' END
  END;
  IF locked THEN txt := txt || ' (admin override: was waiting for ' || waiting || ')'; END IF;
  IF missing THEN txt := txt || ' (admin override: required evidence not added)'; END IF;
  INSERT INTO public.cc_activity (task_id, text, by_label, as_admin) VALUES (p_task, left(txt, 600), who, is_admin);
END $$;
REVOKE EXECUTE ON FUNCTION public.cc_set_task_status(text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cc_set_task_status(text,text,text) TO authenticated;
