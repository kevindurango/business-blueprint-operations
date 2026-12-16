-- Marketing: send videos back to the editor ("Request Changes") and upload revised versions.
--   Schedulers (and managers) can send a video that's ready to schedule (or already scheduled) back to a video editor
--   with change notes, a revision due date and a priority tag. It shows in the editor's "Revisions Needed" list and as
--   a "Revise video" task in their Command Centre work, and they get a notification. The editor uploads the new
--   version (v2, v3…) to Google Drive and it goes straight back into the "Ready to schedule" queue.
-- Also: the video's length and a small preview picture (made in the browser from the editor's file) for the queue.
-- Needs 20261219_01_marketing_video_intake.sql first. Run in Supabase → SQL Editor. Safe to run again.

-- ---------- Version, length and the current change request ----------
ALTER TABLE public.marketing_content ADD COLUMN IF NOT EXISTS video_version int NOT NULL DEFAULT 1;
ALTER TABLE public.marketing_content ADD COLUMN IF NOT EXISTS video_seconds int;
ALTER TABLE public.marketing_content ADD COLUMN IF NOT EXISTS change_notes text NOT NULL DEFAULT '';
ALTER TABLE public.marketing_content ADD COLUMN IF NOT EXISTS change_tag text;
ALTER TABLE public.marketing_content ADD COLUMN IF NOT EXISTS change_due date;
ALTER TABLE public.marketing_content ADD COLUMN IF NOT EXISTS change_by uuid REFERENCES public.cc_people(id) ON DELETE SET NULL;
ALTER TABLE public.marketing_content ADD COLUMN IF NOT EXISTS change_at timestamptz;
ALTER TABLE public.marketing_content DROP CONSTRAINT IF EXISTS marketing_content_revision_check;
ALTER TABLE public.marketing_content ADD CONSTRAINT marketing_content_revision_check CHECK (
  video_version BETWEEN 1 AND 999
  AND (video_seconds IS NULL OR video_seconds BETWEEN 0 AND 86400)
  AND length(change_notes) <= 4000
  AND (change_tag IS NULL OR change_tag IN ('minor', 'reedit', 'audio', 'urgent')));

-- Small preview pictures (a JPEG of about 10 KB each), kept apart so the calendar doesn't load them.
CREATE TABLE IF NOT EXISTS public.marketing_video_thumbs (
  content_id uuid PRIMARY KEY REFERENCES public.marketing_content(id) ON DELETE CASCADE,
  version int NOT NULL DEFAULT 1,
  data text NOT NULL CHECK (data ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$' AND length(data) <= 120000),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.marketing_video_thumbs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mk_thumbs_read ON public.marketing_video_thumbs;
CREATE POLICY mk_thumbs_read ON public.marketing_video_thumbs FOR SELECT TO authenticated
  USING (public.marketing_can_view());
GRANT SELECT ON public.marketing_video_thumbs TO authenticated;

-- ---------- Content rules: the new fields change only through the workflow functions ----------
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
      OR NEW.drive_file_id IS DISTINCT FROM OLD.drive_file_id
      OR NEW.video_version IS DISTINCT FROM OLD.video_version OR NEW.video_seconds IS DISTINCT FROM OLD.video_seconds
      OR (NEW.change_notes, NEW.change_tag, NEW.change_due, NEW.change_by, NEW.change_at)
         IS DISTINCT FROM (OLD.change_notes, OLD.change_tag, OLD.change_due, OLD.change_by, OLD.change_at)) THEN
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

-- A video that was sent back only moves on when its revised version is uploaded.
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
  IF c.uploaded_by IS NOT NULL AND c.status = 'revisions_required' THEN
    RAISE EXCEPTION 'This video was sent back for changes: upload the revised version from Revisions Needed.';
  END IF;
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

-- Command Centre tasks: a video sent back becomes "Revise video: …" for the editor it went to (due on the revision
-- due date); it's done once the new version is uploaded.
CREATE OR REPLACE FUNCTION public.marketing_sync_tasks() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE tid text := 'mk-' || NEW.id::text; proj text; task_status text; t public.cc_tasks;
  pri text := CASE NEW.priority WHEN 'urgent' THEN 'critical' WHEN 'high' THEN 'high' WHEN 'low' THEN 'low' ELSE 'normal' END;
  v_due date := coalesce(NEW.due_date, NEW.publish_date);
  who text := public.cc_by_label();
  v_title text := left(CASE WHEN NEW.uploaded_by IS NOT NULL THEN 'Revise video: ' ELSE 'Content: ' END || NEW.title, 300);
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
    VALUES (tid, v_title,
      CASE WHEN NEW.uploaded_by IS NOT NULL
        THEN 'The scheduler sent this video back for changes. The notes are in Marketing › Revisions Needed; upload the new version there.'
        ELSE 'Marketing content. Its status, files and approvals are in Marketing; this task follows them.' END,
      NEW.assignee_id, proj, v_due, v_due, task_status, now(), pri, 'marketing', NEW.id::text, 'Marketing', 'Marketing',
      CASE WHEN task_status = 'done' THEN now() END, CASE WHEN task_status = 'done' THEN 'Marketing: approved' ELSE '' END, who);
    INSERT INTO public.cc_activity (task_id, text, by_label, as_admin)
    VALUES (tid, 'Created from Marketing content', who, public.cc_is_admin());
  ELSE
    UPDATE public.cc_tasks SET
      title = v_title, person_id = NEW.assignee_id, project_id = proj,
      due = v_due, priority = pri, removed = false, removed_at = NULL, removed_by = '',
      status = task_status, status_at = CASE WHEN status IS DISTINCT FROM task_status THEN now() ELSE status_at END,
      completed_at = CASE WHEN task_status = 'done' THEN coalesce(completed_at, now()) END,
      completed_by = CASE WHEN task_status = 'done' THEN coalesce(nullif(completed_by, ''), 'Marketing: approved') ELSE '' END,
      updated_by = who, updated_at = now()
    WHERE id = tid AND (title, person_id, project_id, due, priority, removed, status)
      IS DISTINCT FROM (v_title, NEW.assignee_id, proj, v_due, pri, false, task_status);
  END IF;
  IF NEW.task_id IS DISTINCT FROM tid THEN
    PERFORM set_config('marketing.via_fn', 'on', true);
    UPDATE public.marketing_content SET task_id = tid WHERE id = NEW.id;
    PERFORM set_config('marketing.via_fn', 'off', true);
  END IF;
  RETURN NULL;
END $$;

-- ---------- Notifications: a new kind for "sent back to you" ----------
ALTER TABLE public.marketing_notifications DROP CONSTRAINT IF EXISTS marketing_notifications_kind_check;
ALTER TABLE public.marketing_notifications ADD CONSTRAINT marketing_notifications_kind_check
  CHECK (kind IN ('ready_to_schedule', 'scheduled', 'unscheduled', 'changes_requested'));

-- Who a video can be sent back to: video editors and Marketing managers (active people only).
CREATE OR REPLACE FUNCTION public.marketing_is_video_editor(p uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.marketing_members m JOIN public.cc_people x ON x.id = m.person_id AND x.active
                 WHERE m.person_id = p AND m.level IN ('editor', 'manager'));
$$;

-- ---------- Submit a video (as before, plus its length) ----------
CREATE OR REPLACE FUNCTION public.marketing_submit_upload(p_title text, p_content_type text, p_notes text, p_drive jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE new_id uuid; me uuid := public.cc_my_person(); who text := public.cc_by_label();
  t text := trim(coalesce(p_title, '')); ty text := trim(coalesce(p_content_type, ''));
  fid text := p_drive->>'driveFileId'; link text := p_drive->>'driveWebViewLink';
  secs int := CASE WHEN p_drive->>'durationSeconds' ~ '^\d{1,5}$' THEN least((p_drive->>'durationSeconds')::int, 86400) END;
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
    drive_file_size = nullif(p_drive->>'fileSize', '')::bigint, video_seconds = secs, video_version = 1
  WHERE id = new_id;
  PERFORM set_config('marketing.via_fn', 'off', true);
  PERFORM public.marketing_log(new_id, 'submitted for scheduling', 'file', NULL, p_drive->>'fileName');
  PERFORM public.marketing_notify(public.marketing_schedulers(), 'ready_to_schedule', new_id,
    coalesce((SELECT name FROM public.cc_people WHERE id = me), who) || ' uploaded "' || left(t, 120) || '" (' || left(ty, 40) || '): ready to schedule.');
  RETURN new_id;
END $$;

-- ---------- Request Changes (schedulers and managers): send it back to an editor ----------
CREATE OR REPLACE FUNCTION public.marketing_request_changes(p_content uuid, p_notes text, p_to uuid, p_due date, p_tag text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.marketing_content; who text := public.cc_by_label(); n text := trim(coalesce(p_notes, ''));
  target uuid; tag text := coalesce(nullif(trim(p_tag), ''), 'minor');
BEGIN
  SELECT * INTO c FROM public.marketing_content WHERE id = p_content FOR UPDATE;
  IF NOT FOUND OR NOT public.marketing_can_view() THEN RAISE EXCEPTION 'Content not found'; END IF;
  IF NOT public.marketing_can_schedule() THEN
    RAISE EXCEPTION 'Only schedulers and Marketing managers can send a video back.';
  END IF;
  IF c.uploaded_by IS NULL OR c.status NOT IN ('ready_to_schedule', 'scheduled') THEN
    RAISE EXCEPTION 'Only uploaded videos that are ready to schedule (or scheduled) can be sent back.';
  END IF;
  IF n = '' THEN RAISE EXCEPTION 'Say what needs to change.'; END IF;
  IF tag NOT IN ('minor', 'reedit', 'audio', 'urgent') THEN RAISE EXCEPTION 'Unknown priority tag.'; END IF;
  target := coalesce(p_to, c.uploaded_by);
  IF NOT public.marketing_is_video_editor(target) THEN
    RAISE EXCEPTION 'Send it back to a video editor (or a Marketing manager).';
  END IF;
  IF p_due IS NOT NULL AND p_due < current_date THEN RAISE EXCEPTION 'The revision due date has passed.'; END IF;
  PERFORM set_config('marketing.via_fn', 'on', true);
  UPDATE public.marketing_content SET status = 'revisions_required', publish_date = NULL, publish_time = NULL,
    assignee_id = target, due_date = p_due,
    priority = CASE WHEN tag = 'urgent' THEN 'urgent' ELSE priority END,
    change_notes = left(n, 4000), change_tag = tag, change_due = p_due,
    change_by = public.cc_my_person(), change_at = now()
  WHERE id = p_content;
  PERFORM set_config('marketing.via_fn', 'off', true);
  INSERT INTO public.marketing_approvals (content_id, revision, action, by_person, by_label, feedback)
  VALUES (p_content, c.revision, 'revisions', public.cc_my_person(), who,
    left('v' || c.video_version || ' · ' || CASE tag WHEN 'minor' THEN 'Minor tweak' WHEN 'reedit' THEN 'Re-edit'
      WHEN 'audio' THEN 'Audio/Captions' ELSE 'Urgent' END || ': ' || n, 5000));
  PERFORM public.marketing_log(p_content, 'changes requested', 'video', 'v' || c.video_version, left(n, 2000));
  -- Off the queue (and the calendar): clear those alerts; tell the editor.
  UPDATE public.marketing_notifications SET read_at = coalesce(read_at, now())
  WHERE content_id = p_content AND kind = 'ready_to_schedule';
  DELETE FROM public.marketing_notifications WHERE content_id = p_content AND kind = 'scheduled';
  PERFORM public.marketing_notify(ARRAY[target], 'changes_requested', p_content,
    who || ' sent back "' || left(c.title, 100) || '" (v' || c.video_version || ')' ||
    CASE WHEN p_due IS NOT NULL THEN ', due ' || to_char(p_due, 'Dy DD Mon') ELSE '' END || ': ' || left(n, 200));
END $$;

-- ---------- Upload the revised version (the editor it was sent to, whoever uploaded it, or a manager) ----------
CREATE OR REPLACE FUNCTION public.marketing_submit_revision(p_content uuid, p_notes text, p_drive jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.marketing_content; me uuid := public.cc_my_person(); who text := public.cc_by_label();
  fid text := p_drive->>'driveFileId'; link text := p_drive->>'driveWebViewLink'; v int;
  secs int := CASE WHEN p_drive->>'durationSeconds' ~ '^\d{1,5}$' THEN least((p_drive->>'durationSeconds')::int, 86400) END;
BEGIN
  SELECT * INTO c FROM public.marketing_content WHERE id = p_content FOR UPDATE;
  IF NOT FOUND OR NOT public.marketing_can_view() THEN RAISE EXCEPTION 'Content not found'; END IF;
  IF coalesce(public.marketing_level(), '') NOT IN ('editor', 'manager') THEN
    RAISE EXCEPTION 'Only video editors and Marketing managers can upload videos.';
  END IF;
  IF c.uploaded_by IS NULL OR c.status <> 'revisions_required' THEN
    RAISE EXCEPTION 'This video isn''t waiting for a revised version.';
  END IF;
  IF NOT (public.marketing_is_manager() OR me IN (c.assignee_id, c.uploaded_by)) THEN
    RAISE EXCEPTION 'This revision was sent to someone else.';
  END IF;
  IF fid IS NULL OR fid !~ '^[A-Za-z0-9_-]{10,200}$' THEN RAISE EXCEPTION 'Upload the revised file to Google Drive first.'; END IF;
  IF fid = c.drive_file_id THEN RAISE EXCEPTION 'That''s the same file as before: upload the revised version.'; END IF;
  IF link IS NULL OR link !~* '^https://' THEN RAISE EXCEPTION 'The Google Drive link is missing.'; END IF;
  v := c.video_version + 1;
  PERFORM set_config('marketing.via_fn', 'on', true);
  UPDATE public.marketing_content SET status = 'ready_to_schedule', uploaded_by = me, uploaded_at = now(),
    drive_file_id = fid, drive_web_view_link = left(link, 2000),
    drive_thumbnail_link = nullif(left(p_drive->>'thumbnailLink', 2000), ''),
    drive_file_name = left(p_drive->>'fileName', 300), drive_mime_type = left(p_drive->>'mimeType', 200),
    drive_file_size = nullif(p_drive->>'fileSize', '')::bigint, video_seconds = secs, video_version = v,
    editor_notes = CASE WHEN coalesce(trim(p_notes), '') <> '' THEN left(trim(p_notes), 4000) ELSE editor_notes END
  WHERE id = p_content;
  PERFORM set_config('marketing.via_fn', 'off', true);
  -- The earlier version stays in Google Drive; its link is kept in the history.
  PERFORM public.marketing_log(p_content, 'revised video uploaded', 'video',
    'v' || c.video_version || coalesce(': ' || c.drive_web_view_link, ''), 'v' || v || ': ' || coalesce(p_drive->>'fileName', ''));
  UPDATE public.marketing_notifications SET read_at = coalesce(read_at, now())
  WHERE content_id = p_content AND kind = 'changes_requested';
  PERFORM public.marketing_notify(public.marketing_schedulers() || ARRAY[c.change_by], 'ready_to_schedule', p_content,
    coalesce((SELECT name FROM public.cc_people WHERE id = me), who) || ' uploaded v' || v || ' of "' || left(c.title, 120) ||
    '": ready to schedule.');
END $$;

-- ---------- Preview picture: whoever can edit it (an editor right after uploading), or a scheduler ----------
CREATE OR REPLACE FUNCTION public.marketing_set_thumb(p_content uuid, p_data text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.marketing_content;
BEGIN
  SELECT * INTO c FROM public.marketing_content WHERE id = p_content;
  IF NOT FOUND OR NOT public.marketing_can_view() THEN RAISE EXCEPTION 'Content not found'; END IF;
  IF NOT public.marketing_can_edit(p_content) THEN RAISE EXCEPTION 'You can''t change this video.'; END IF;
  IF c.uploaded_by IS NULL THEN RAISE EXCEPTION 'Only uploaded videos have a preview picture.'; END IF;
  INSERT INTO public.marketing_video_thumbs (content_id, version, data) VALUES (p_content, c.video_version, p_data)
  ON CONFLICT (content_id) DO UPDATE SET version = EXCLUDED.version, data = EXCLUDED.data, updated_at = now();
END $$;

REVOKE ALL ON FUNCTION public.marketing_is_video_editor(uuid),
  public.marketing_request_changes(uuid, text, uuid, date, text),
  public.marketing_submit_revision(uuid, text, jsonb), public.marketing_set_thumb(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.marketing_request_changes(uuid, text, uuid, date, text),
  public.marketing_submit_revision(uuid, text, jsonb), public.marketing_set_thumb(uuid, text) TO authenticated;
