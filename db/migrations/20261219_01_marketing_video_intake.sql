-- Marketing: video intake and scheduling (two roles).
--   Video editors upload a finished video (to Google Drive, through n8n) with a title and content type: it goes into
--   the "Ready to schedule" queue. Schedulers pick it up, set the publish date, time, platforms and caption, and
--   schedule it; scheduling counts as its approval. Once scheduled it leaves the editor's list.
-- Adds:
--   * two Marketing access levels: editor (submit videos, see their own submissions) and scheduler (the queue,
--     scheduling, the calendar; edits any content, but doesn't manage access or archive);
--   * the "Ready to schedule" stage (before Scheduled);
--   * Google Drive details on content (only the file's id, links, name, type and size: no video in the database),
--     who uploaded it and when, and editor notes;
--   * in-app notifications (to schedulers when a video is submitted, to the editor when it's scheduled), sent live.
-- Needs 20261218_01_marketing_calendar.sql first. Run in Supabase → SQL Editor. Safe to run again.

-- ---------- Permission checks always answer yes or no ----------
-- For someone outside Marketing the level is NULL, and "NULL NOT IN (...)" or "NOT (NULL = ...)" is neither true
-- nor false, so a check written as "IF NOT allowed THEN refuse" let them through. Every check now returns a definite
-- true/false (this also fixes "Plan" and collaborators from the first Marketing release).
CREATE OR REPLACE FUNCTION public.marketing_can_view() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT public.marketing_level() IS NOT NULL $$;
CREATE OR REPLACE FUNCTION public.marketing_is_manager() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT coalesce(public.marketing_level() = 'manager', false) $$;
CREATE OR REPLACE FUNCTION public.marketing_can_review(p_content uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(public.marketing_level() IN ('manager', 'approver'), false) OR (public.marketing_can_view() AND EXISTS (
    SELECT 1 FROM public.marketing_content c WHERE c.id = p_content
      AND public.cc_my_person() IN (c.reviewer_id, c.approver_id)));
$$;
CREATE OR REPLACE FUNCTION public.marketing_plan_from_task(p_task text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.cc_tasks; new_id uuid; plat text;
BEGIN
  IF coalesce(public.marketing_level(), '') NOT IN ('manager', 'member', 'scheduler') THEN
    RAISE EXCEPTION 'Only Marketing members can plan content.';
  END IF;
  SELECT * INTO t FROM public.cc_tasks WHERE id = p_task AND NOT removed AND source = 'workflow';
  IF NOT FOUND THEN RAISE EXCEPTION 'Task not found'; END IF;
  SELECT c.id INTO new_id FROM public.marketing_content c WHERE c.source_task_id = p_task;
  IF new_id IS NOT NULL THEN RETURN new_id; END IF;
  INSERT INTO public.marketing_content (title, description, publish_date, due_date, status, priority, content_type)
  VALUES (left(t.title, 200), 'Planned from the event workflow task "' || left(t.title, 200) || '".', t.due, t.due, 'planned',
          CASE t.priority WHEN 'critical' THEN 'urgent' WHEN 'high' THEN 'high' WHEN 'low' THEN 'low' ELSE 'medium' END,
          CASE t.component WHEN 'SOC' THEN 'Social post' WHEN 'EML' THEN 'Email' WHEN 'GFX' THEN 'Graphic' WHEN 'REC' THEN 'Video' ELSE '' END)
  RETURNING id INTO new_id;
  PERFORM set_config('marketing.via_fn', 'on', true);
  UPDATE public.marketing_content SET source_task_id = p_task WHERE id = new_id;
  PERFORM set_config('marketing.via_fn', 'off', true);
  plat := CASE t.component WHEN 'EML' THEN 'email' WHEN 'SOC' THEN 'facebook' END;
  IF plat IS NOT NULL THEN
    INSERT INTO public.marketing_content_platforms (content_id, platform_id) VALUES (new_id, plat) ON CONFLICT DO NOTHING;
  END IF;
  RETURN new_id;
END $$;
CREATE OR REPLACE FUNCTION public.marketing_set_collaborators(p_content uuid, p_people uuid[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT coalesce(public.marketing_is_manager() OR public.marketing_level() = 'scheduler' OR (public.marketing_can_edit(p_content) AND EXISTS (
      SELECT 1 FROM public.marketing_content WHERE id = p_content AND created_by = public.cc_my_person())), false) THEN
    RAISE EXCEPTION 'Only Marketing managers (or whoever created it) can change collaborators.';
  END IF;
  DELETE FROM public.marketing_collaborators WHERE content_id = p_content AND NOT (person_id = ANY (coalesce(p_people, '{}')));
  INSERT INTO public.marketing_collaborators (content_id, person_id)
  SELECT p_content, x FROM unnest(coalesce(p_people, '{}')) x ON CONFLICT DO NOTHING;
  PERFORM public.marketing_log(p_content, 'updated', 'collaborators', NULL,
    (SELECT string_agg(name, ', ' ORDER BY name) FROM public.cc_people WHERE id = ANY (coalesce(p_people, '{}'))));
END $$;

-- ---------- Levels and stage ----------
ALTER TABLE public.marketing_members DROP CONSTRAINT IF EXISTS marketing_members_level_check;
ALTER TABLE public.marketing_members ADD CONSTRAINT marketing_members_level_check
  CHECK (level IN ('manager', 'member', 'approver', 'editor', 'scheduler'));

ALTER TABLE public.marketing_content DROP CONSTRAINT IF EXISTS marketing_content_status_check;
ALTER TABLE public.marketing_content ADD CONSTRAINT marketing_content_status_check
  CHECK (status IN ('idea', 'planned', 'briefing', 'in_production', 'internal_review', 'revisions_required',
                    'approved', 'ready_to_schedule', 'scheduled', 'published', 'archived'));

-- ---------- Upload details ----------
ALTER TABLE public.marketing_content ADD COLUMN IF NOT EXISTS uploaded_by uuid REFERENCES public.cc_people(id) ON DELETE SET NULL;
ALTER TABLE public.marketing_content ADD COLUMN IF NOT EXISTS uploaded_at timestamptz;
ALTER TABLE public.marketing_content ADD COLUMN IF NOT EXISTS editor_notes text NOT NULL DEFAULT '';
ALTER TABLE public.marketing_content ADD COLUMN IF NOT EXISTS drive_file_id text;
ALTER TABLE public.marketing_content ADD COLUMN IF NOT EXISTS drive_web_view_link text;
ALTER TABLE public.marketing_content ADD COLUMN IF NOT EXISTS drive_thumbnail_link text;
ALTER TABLE public.marketing_content ADD COLUMN IF NOT EXISTS drive_file_name text;
ALTER TABLE public.marketing_content ADD COLUMN IF NOT EXISTS drive_mime_type text;
ALTER TABLE public.marketing_content ADD COLUMN IF NOT EXISTS drive_file_size bigint;
ALTER TABLE public.marketing_content DROP CONSTRAINT IF EXISTS marketing_content_drive_check;
ALTER TABLE public.marketing_content ADD CONSTRAINT marketing_content_drive_check CHECK (
  length(editor_notes) <= 4000
  AND (drive_file_id IS NULL OR drive_file_id ~ '^[A-Za-z0-9_-]{10,200}$')
  AND (drive_web_view_link IS NULL OR (drive_web_view_link ~* '^https://' AND length(drive_web_view_link) <= 2000))
  AND (drive_thumbnail_link IS NULL OR (drive_thumbnail_link ~* '^https://' AND length(drive_thumbnail_link) <= 2000))
  AND (drive_file_name IS NULL OR length(drive_file_name) <= 300)
  AND (drive_mime_type IS NULL OR length(drive_mime_type) <= 200)
  AND (drive_file_size IS NULL OR drive_file_size >= 0));
CREATE INDEX IF NOT EXISTS marketing_content_uploaded_by_idx ON public.marketing_content (uploaded_by);

-- ---------- Who can edit ----------
-- Managers and schedulers: any content that isn't archived. Members: their own pieces (as before). Editors: the
-- videos they uploaded, until they're scheduled.
CREATE OR REPLACE FUNCTION public.marketing_can_edit(p_content uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE public.marketing_level()
    WHEN 'manager' THEN true
    WHEN 'scheduler' THEN EXISTS (SELECT 1 FROM public.marketing_content c WHERE c.id = p_content AND c.status <> 'archived')
    WHEN 'member' THEN EXISTS (
      SELECT 1 FROM public.marketing_content c WHERE c.id = p_content AND c.status <> 'archived' AND (
        c.assignee_id = public.cc_my_person() OR c.created_by = public.cc_my_person()
        OR EXISTS (SELECT 1 FROM public.marketing_collaborators x
                   WHERE x.content_id = c.id AND x.person_id = public.cc_my_person())))
    WHEN 'editor' THEN EXISTS (
      SELECT 1 FROM public.marketing_content c WHERE c.id = p_content AND c.status = 'ready_to_schedule'
        AND c.uploaded_by = public.cc_my_person())
    ELSE false END;
$$;
CREATE OR REPLACE FUNCTION public.marketing_can_schedule() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(public.marketing_level() IN ('manager', 'scheduler'), false);
$$;

-- Content rules: schedulers may also assign people, and may edit the copy of content they've scheduled (scheduling
-- is its approval). Copy reviewed through Approvals stays locked as before.
CREATE OR REPLACE FUNCTION public.marketing_content_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE via_fn boolean := coalesce(current_setting('marketing.via_fn', true), '') = 'on';
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := coalesce(public.cc_my_person(), NEW.created_by);
    NEW.created_by_label := public.cc_by_label();
    RETURN NEW;
  END IF;
  IF NOT via_fn AND (NEW.status IS DISTINCT FROM OLD.status OR NEW.revision IS DISTINCT FROM OLD.revision
      OR NEW.published_at IS DISTINCT FROM OLD.published_at OR NEW.archived_from IS DISTINCT FROM OLD.archived_from
      OR (NEW.task_id IS DISTINCT FROM OLD.task_id AND NEW.task_id IS NOT NULL)
      OR (NEW.review_task_id IS DISTINCT FROM OLD.review_task_id AND NEW.review_task_id IS NOT NULL)
      OR (NEW.source_task_id IS DISTINCT FROM OLD.source_task_id AND NEW.source_task_id IS NOT NULL)
      OR (NEW.created_by IS DISTINCT FROM OLD.created_by AND NEW.created_by IS NOT NULL)
      OR NEW.uploaded_by IS DISTINCT FROM OLD.uploaded_by OR NEW.uploaded_at IS DISTINCT FROM OLD.uploaded_at
      OR NEW.drive_file_id IS DISTINCT FROM OLD.drive_file_id) THEN
    RAISE EXCEPTION 'Use the workflow buttons to change the status.';
  END IF;
  IF NOT via_fn AND (OLD.status IN ('internal_review', 'approved', 'published')
                     OR (OLD.status = 'scheduled' AND NOT public.marketing_can_schedule())) AND (
      NEW.title, NEW.description, NEW.caption, NEW.headline, NEW.hashtags, NEW.cta, NEW.brief,
      NEW.creative_direction, NEW.reference_links, NEW.content_type, NEW.format)
    IS DISTINCT FROM (OLD.title, OLD.description, OLD.caption, OLD.headline, OLD.hashtags, OLD.cta, OLD.brief,
      OLD.creative_direction, OLD.reference_links, OLD.content_type, OLD.format) THEN
    RAISE EXCEPTION 'This content is in review or approved, so its copy is locked. Use "Change it (needs approval again)" to edit it.';
  END IF;
  IF NOT via_fn AND NOT public.marketing_can_schedule() AND (NEW.assignee_id IS DISTINCT FROM OLD.assignee_id
      OR NEW.reviewer_id IS DISTINCT FROM OLD.reviewer_id OR NEW.approver_id IS DISTINCT FROM OLD.approver_id) THEN
    RAISE EXCEPTION 'Only Marketing managers and schedulers can change who it''s assigned to or who reviews it.';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;

-- Platforms: locked like the copy (schedulers may change them on content they schedule).
CREATE OR REPLACE FUNCTION public.marketing_set_platforms(p_content uuid, p_platforms text[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE old text;
BEGIN
  IF NOT public.marketing_can_edit(p_content) THEN RAISE EXCEPTION 'You can''t edit this content.'; END IF;
  IF EXISTS (SELECT 1 FROM public.marketing_content WHERE id = p_content AND (status IN ('internal_review', 'approved', 'published')
             OR (status = 'scheduled' AND NOT public.marketing_can_schedule()))) THEN
    RAISE EXCEPTION 'This content is in review or approved, so its platforms are locked. Use "Change it (needs approval again)" to edit it.';
  END IF;
  SELECT string_agg(platform_id, ', ' ORDER BY platform_id) INTO old FROM public.marketing_content_platforms WHERE content_id = p_content;
  DELETE FROM public.marketing_content_platforms WHERE content_id = p_content AND NOT (platform_id = ANY (coalesce(p_platforms, '{}')));
  INSERT INTO public.marketing_content_platforms (content_id, platform_id)
  SELECT p_content, x FROM unnest(coalesce(p_platforms, '{}')) x ON CONFLICT DO NOTHING;
  IF old IS DISTINCT FROM (SELECT string_agg(x, ', ' ORDER BY x) FROM unnest(coalesce(p_platforms, '{}')) x) THEN
    PERFORM public.marketing_log(p_content, 'updated', 'platforms', old,
      (SELECT string_agg(x, ', ' ORDER BY x) FROM unnest(coalesce(p_platforms, '{}')) x));
  END IF;
END $$;

-- Command Centre tasks: content that's ready to schedule (or later) counts as made.
CREATE OR REPLACE FUNCTION public.marketing_sync_tasks() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE tid text := 'mk-' || NEW.id::text; proj text; task_status text; t public.cc_tasks;
  pri text := CASE NEW.priority WHEN 'urgent' THEN 'critical' WHEN 'high' THEN 'high' WHEN 'low' THEN 'low' ELSE 'normal' END;
  v_due date := coalesce(NEW.due_date, NEW.publish_date);
  who text := public.cc_by_label();
BEGIN
  SELECT project_id INTO proj FROM public.marketing_campaigns WHERE id = NEW.campaign_id;
  task_status := CASE
    WHEN NEW.status IN ('approved', 'ready_to_schedule', 'scheduled', 'published') THEN 'done'
    WHEN NEW.status IN ('in_production', 'revisions_required', 'internal_review') THEN 'in_progress'
    ELSE 'not_started' END;
  SELECT * INTO t FROM public.cc_tasks WHERE id = tid;
  IF NEW.assignee_id IS NULL OR NEW.status = 'archived' THEN
    IF FOUND AND NOT t.removed THEN
      UPDATE public.cc_tasks SET removed = true, removed_at = now(),
        removed_by = CASE WHEN NEW.status = 'archived' THEN 'Marketing: content archived' ELSE 'Marketing: no one assigned' END,
        updated_by = who, updated_at = now() WHERE id = tid;
    END IF;
    RETURN NULL;
  END IF;
  IF NOT FOUND THEN
    INSERT INTO public.cc_tasks (id, title, description, person_id, project_id, due, original_due, status, status_at,
      priority, source, source_ref, source_label, owner_role, completed_at, completed_by, updated_by)
    VALUES (tid, left('Content: ' || NEW.title, 300),
      'Marketing content. Its status, files and approvals are in Marketing; this task follows them.',
      NEW.assignee_id, proj, v_due, v_due, task_status, now(), pri, 'marketing', NEW.id::text, 'Marketing', 'Marketing',
      CASE WHEN task_status = 'done' THEN now() END, CASE WHEN task_status = 'done' THEN 'Marketing: approved' ELSE '' END, who);
    INSERT INTO public.cc_activity (task_id, text, by_label, as_admin)
    VALUES (tid, 'Created from Marketing content', who, public.cc_is_admin());
  ELSE
    UPDATE public.cc_tasks SET
      title = left('Content: ' || NEW.title, 300), person_id = NEW.assignee_id, project_id = proj,
      due = v_due, priority = pri, removed = false, removed_at = NULL, removed_by = '',
      status = task_status, status_at = CASE WHEN status IS DISTINCT FROM task_status THEN now() ELSE status_at END,
      completed_at = CASE WHEN task_status = 'done' THEN coalesce(completed_at, now()) END,
      completed_by = CASE WHEN task_status = 'done' THEN coalesce(nullif(completed_by, ''), 'Marketing: approved') ELSE '' END,
      updated_by = who, updated_at = now()
    WHERE id = tid AND (title, person_id, project_id, due, priority, removed, status)
      IS DISTINCT FROM (left('Content: ' || NEW.title, 300), NEW.assignee_id, proj, v_due, pri, false, task_status);
  END IF;
  IF NEW.task_id IS DISTINCT FROM tid THEN
    PERFORM set_config('marketing.via_fn', 'on', true);
    UPDATE public.marketing_content SET task_id = tid WHERE id = NEW.id;
    PERFORM set_config('marketing.via_fn', 'off', true);
  END IF;
  RETURN NULL;
END $$;

-- Simple moves: "Ready to schedule" goes to Scheduled only through marketing_schedule().
CREATE OR REPLACE FUNCTION public.marketing_set_status(p_content uuid, p_to text, p_note text DEFAULT '')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.marketing_content; ok boolean := false;
BEGIN
  SELECT * INTO c FROM public.marketing_content WHERE id = p_content FOR UPDATE;
  IF NOT FOUND OR NOT public.marketing_can_view() THEN RAISE EXCEPTION 'Content not found'; END IF;
  IF c.status = p_to THEN RETURN; END IF;
  IF p_to = 'internal_review' THEN RAISE EXCEPTION 'Use Submit for review.'; END IF;
  IF p_to IN ('approved', 'revisions_required') AND c.status = 'internal_review' THEN
    RAISE EXCEPTION 'Use Approve or Request revisions.';
  END IF;
  IF p_to = 'published' THEN RAISE EXCEPTION 'Use Mark as published.'; END IF;
  IF p_to = 'archived' THEN RAISE EXCEPTION 'Use Archive.'; END IF;
  IF c.status = 'ready_to_schedule' AND p_to = 'scheduled' THEN RAISE EXCEPTION 'Use Schedule content.'; END IF;
  IF p_to = 'ready_to_schedule' THEN RAISE EXCEPTION 'Use Move back to Ready to schedule.'; END IF;
  IF NOT public.marketing_can_edit(p_content) THEN
    RAISE EXCEPTION 'Only its assignee, creator, collaborators or a Marketing manager can change this.';
  END IF;
  ok := (c.status IN ('idea', 'planned', 'briefing', 'in_production', 'revisions_required')
           AND p_to IN ('idea', 'planned', 'briefing', 'in_production'))
     OR (c.status = 'approved' AND p_to = 'scheduled')
     OR (c.status = 'scheduled' AND p_to = 'approved' AND c.uploaded_by IS NULL)
     OR (c.status IN ('approved', 'scheduled') AND p_to = 'in_production' AND c.uploaded_by IS NULL)
     OR (c.status = 'published' AND p_to = 'scheduled' AND public.marketing_is_manager());
  IF NOT ok THEN
    RAISE EXCEPTION 'Content can''t move from % to % directly.', replace(c.status, '_', ' '), replace(p_to, '_', ' ');
  END IF;
  IF p_to = 'scheduled' AND c.publish_date IS NULL THEN RAISE EXCEPTION 'Set a publish date first.'; END IF;
  PERFORM set_config('marketing.via_fn', 'on', true);
  UPDATE public.marketing_content SET status = p_to,
    published_at = CASE WHEN p_to = 'scheduled' AND c.status = 'published' THEN NULL ELSE published_at END
  WHERE id = p_content;
  PERFORM set_config('marketing.via_fn', 'off', true);
  IF coalesce(trim(p_note), '') <> '' THEN
    PERFORM public.marketing_log(p_content, 'note', 'status', NULL, trim(p_note));
  END IF;
END $$;

-- ---------- Notifications ----------
CREATE TABLE IF NOT EXISTS public.marketing_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id uuid NOT NULL REFERENCES public.cc_people(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('ready_to_schedule', 'scheduled', 'unscheduled')),
  content_id uuid REFERENCES public.marketing_content(id) ON DELETE CASCADE,
  text text NOT NULL CHECK (length(text) BETWEEN 1 AND 500),
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS marketing_notifications_person_idx ON public.marketing_notifications (person_id, created_at DESC);
-- One of each kind per person per piece (a resubmission or reschedule updates it instead of adding another).
CREATE UNIQUE INDEX IF NOT EXISTS marketing_notifications_once_idx ON public.marketing_notifications (person_id, kind, content_id);
ALTER TABLE public.marketing_notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mk_own ON public.marketing_notifications;
CREATE POLICY mk_own ON public.marketing_notifications FOR SELECT TO authenticated
  USING (person_id = public.cc_my_person() AND public.marketing_can_view());
GRANT SELECT ON public.marketing_notifications TO authenticated;

CREATE OR REPLACE FUNCTION public.marketing_notify(p_people uuid[], p_kind text, p_content uuid, p_text text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.marketing_notifications (person_id, kind, content_id, text)
  SELECT DISTINCT x, p_kind, p_content, left(p_text, 500) FROM unnest(p_people) x
  WHERE x IS NOT NULL AND x IS DISTINCT FROM public.cc_my_person()
  ON CONFLICT (person_id, kind, content_id) DO UPDATE SET text = EXCLUDED.text, read_at = NULL, created_at = now();
$$;

-- Mark some (or, with NULL, all) of my notifications read.
CREATE OR REPLACE FUNCTION public.marketing_mark_read(p_ids uuid[] DEFAULT NULL)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.marketing_notifications SET read_at = now()
  WHERE person_id = public.cc_my_person() AND read_at IS NULL AND (p_ids IS NULL OR id = ANY (p_ids));
$$;

-- Who gets "ready to schedule" alerts: schedulers (and Marketing managers listed on the Access page).
CREATE OR REPLACE FUNCTION public.marketing_schedulers() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(array_agg(m.person_id), '{}') FROM public.marketing_members m
  JOIN public.cc_people p ON p.id = m.person_id AND p.active
  WHERE m.level IN ('scheduler', 'manager');
$$;

-- ---------- Submit a video for scheduling (editors and managers) ----------
CREATE OR REPLACE FUNCTION public.marketing_submit_upload(p_title text, p_content_type text, p_notes text, p_drive jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE new_id uuid; me uuid := public.cc_my_person(); who text := public.cc_by_label();
  t text := trim(coalesce(p_title, '')); ty text := trim(coalesce(p_content_type, ''));
  fid text := p_drive->>'driveFileId'; link text := p_drive->>'driveWebViewLink';
BEGIN
  IF coalesce(public.marketing_level(), '') NOT IN ('editor', 'manager') THEN
    RAISE EXCEPTION 'Only video editors and Marketing managers can submit videos.';
  END IF;
  IF t = '' THEN RAISE EXCEPTION 'Give it a title.'; END IF;
  IF ty = '' THEN RAISE EXCEPTION 'Choose a content type.'; END IF;
  IF fid IS NULL OR fid !~ '^[A-Za-z0-9_-]{10,200}$' THEN RAISE EXCEPTION 'Upload the file to Google Drive first.'; END IF;
  IF link IS NULL OR link !~* '^https://' THEN RAISE EXCEPTION 'The Google Drive link is missing.'; END IF;
  INSERT INTO public.marketing_content (title, content_type, status, editor_notes, priority)
  VALUES (left(t, 200), left(ty, 60), 'idea', left(coalesce(trim(p_notes), ''), 4000), 'medium')
  RETURNING id INTO new_id;
  PERFORM set_config('marketing.via_fn', 'on', true);
  UPDATE public.marketing_content SET status = 'ready_to_schedule', uploaded_by = me, uploaded_at = now(),
    drive_file_id = fid, drive_web_view_link = left(link, 2000),
    drive_thumbnail_link = nullif(left(p_drive->>'thumbnailLink', 2000), ''),
    drive_file_name = left(p_drive->>'fileName', 300), drive_mime_type = left(p_drive->>'mimeType', 200),
    drive_file_size = nullif(p_drive->>'fileSize', '')::bigint
  WHERE id = new_id;
  PERFORM set_config('marketing.via_fn', 'off', true);
  PERFORM public.marketing_log(new_id, 'submitted for scheduling', 'file', NULL, p_drive->>'fileName');
  PERFORM public.marketing_notify(public.marketing_schedulers(), 'ready_to_schedule', new_id,
    coalesce((SELECT name FROM public.cc_people WHERE id = me), who) || ' uploaded "' || left(t, 120) || '" (' || left(ty, 40) || '): ready to schedule.');
  RETURN new_id;
END $$;

-- ---------- Schedule (schedulers and managers): sets when and where, and counts as the approval ----------
CREATE OR REPLACE FUNCTION public.marketing_schedule(p_content uuid, p_date date, p_time time, p_time_zone text,
  p_platforms text[], p_caption text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.marketing_content; who text := public.cc_by_label(); was text;
BEGIN
  SELECT * INTO c FROM public.marketing_content WHERE id = p_content FOR UPDATE;
  IF NOT FOUND OR NOT public.marketing_can_view() THEN RAISE EXCEPTION 'Content not found'; END IF;
  IF NOT public.marketing_can_schedule() THEN RAISE EXCEPTION 'Only schedulers and Marketing managers can schedule content.'; END IF;
  IF c.status NOT IN ('ready_to_schedule', 'scheduled') THEN
    RAISE EXCEPTION 'Only content that''s ready to schedule can be scheduled here (this one is %).', replace(c.status, '_', ' ');
  END IF;
  IF p_date IS NULL THEN RAISE EXCEPTION 'Choose a publish date.'; END IF;
  IF coalesce(cardinality(p_platforms), 0) = 0 THEN RAISE EXCEPTION 'Choose at least one platform.'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(p_platforms) x WHERE NOT EXISTS (SELECT 1 FROM public.marketing_platforms pl WHERE pl.id = x)) THEN
    RAISE EXCEPTION 'Unknown platform.';
  END IF;
  was := c.status;
  PERFORM set_config('marketing.via_fn', 'on', true);
  UPDATE public.marketing_content SET status = 'scheduled', publish_date = p_date, publish_time = p_time,
    time_zone = coalesce(nullif(trim(p_time_zone), ''), time_zone), caption = left(coalesce(p_caption, ''), 10000),
    revision = CASE WHEN was = 'ready_to_schedule' THEN revision + 1 ELSE revision END
  WHERE id = p_content;
  DELETE FROM public.marketing_content_platforms WHERE content_id = p_content AND NOT (platform_id = ANY (p_platforms));
  INSERT INTO public.marketing_content_platforms (content_id, platform_id)
  SELECT p_content, x FROM unnest(p_platforms) x ON CONFLICT DO NOTHING;
  PERFORM set_config('marketing.via_fn', 'off', true);
  IF was = 'ready_to_schedule' THEN
    INSERT INTO public.marketing_approvals (content_id, revision, action, by_person, by_label, feedback)
    VALUES (p_content, c.revision + 1, 'approved', public.cc_my_person(), who, 'Approved by scheduling it.');
  END IF;
  PERFORM public.marketing_notify(ARRAY[c.uploaded_by], 'scheduled', p_content,
    who || ' scheduled "' || left(c.title, 120) || '" for ' || to_char(p_date, 'Dy DD Mon') ||
    CASE WHEN p_time IS NOT NULL THEN ', ' || to_char(p_time, 'HH12:MI am') ELSE '' END || '.');
  -- It's off the "ready to schedule" queue: clear that alert for everyone.
  UPDATE public.marketing_notifications SET read_at = coalesce(read_at, now())
  WHERE content_id = p_content AND kind = 'ready_to_schedule';
END $$;

-- Back to the queue (schedulers and managers): off the calendar until it's scheduled again.
CREATE OR REPLACE FUNCTION public.marketing_unschedule(p_content uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.marketing_content;
BEGIN
  SELECT * INTO c FROM public.marketing_content WHERE id = p_content FOR UPDATE;
  IF NOT FOUND OR NOT public.marketing_can_view() THEN RAISE EXCEPTION 'Content not found'; END IF;
  IF NOT public.marketing_can_schedule() THEN RAISE EXCEPTION 'Only schedulers and Marketing managers can do this.'; END IF;
  IF c.status <> 'scheduled' THEN RAISE EXCEPTION 'Only scheduled content can go back to the queue.'; END IF;
  PERFORM set_config('marketing.via_fn', 'on', true);
  UPDATE public.marketing_content SET status = 'ready_to_schedule', publish_date = NULL, publish_time = NULL WHERE id = p_content;
  PERFORM set_config('marketing.via_fn', 'off', true);
  DELETE FROM public.marketing_notifications WHERE content_id = p_content AND kind = 'scheduled';
END $$;

REVOKE ALL ON FUNCTION public.marketing_can_schedule(), public.marketing_notify(uuid[], text, uuid, text),
  public.marketing_mark_read(uuid[]), public.marketing_schedulers(),
  public.marketing_submit_upload(text, text, text, jsonb),
  public.marketing_schedule(uuid, date, time, text, text[], text), public.marketing_unschedule(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.marketing_can_schedule(), public.marketing_mark_read(uuid[]),
  public.marketing_submit_upload(text, text, text, jsonb),
  public.marketing_schedule(uuid, date, time, text, text[], text), public.marketing_unschedule(uuid) TO authenticated;

-- ---------- Live updates: the queue and the bell refresh by themselves ----------
DO $rt$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'marketing_content') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.marketing_content;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'marketing_notifications') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.marketing_notifications;
    END IF;
  END IF;
END
$rt$;
