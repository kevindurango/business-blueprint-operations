-- Marketing: the task for content sent back for changes is now "Revise content: …" (was "Revise video: …"), since
-- creators upload photos, graphics and articles too.
-- Needs 20261219_02_marketing_revisions.sql first. Run in Supabase → SQL Editor. Safe to run again.

CREATE OR REPLACE FUNCTION public.marketing_sync_tasks() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE tid text := 'mk-' || NEW.id::text; proj text; task_status text; t public.cc_tasks;
  pri text := CASE NEW.priority WHEN 'urgent' THEN 'critical' WHEN 'high' THEN 'high' WHEN 'low' THEN 'low' ELSE 'normal' END;
  v_due date := coalesce(NEW.due_date, NEW.publish_date);
  who text := public.cc_by_label();
  v_title text := left(CASE WHEN NEW.uploaded_by IS NOT NULL THEN 'Revise content: ' ELSE 'Content: ' END || NEW.title, 300);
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
        THEN 'The scheduler sent this content back for changes. The notes are in Marketing › Revisions Needed; upload the new version there.'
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

-- Rename the tasks that already exist (only Marketing's own "Revise video: " tasks; nothing else changes).
UPDATE public.cc_tasks
SET title = left('Revise content: ' || substr(title, length('Revise video: ') + 1), 300),
    description = replace(description, 'sent this video back', 'sent this content back'),
    updated_at = now()
WHERE source = 'marketing' AND title LIKE 'Revise video: %';

-- Check: should be 0.
SELECT count(*) AS "still called Revise video" FROM public.cc_tasks
WHERE source = 'marketing' AND title LIKE 'Revise video: %';
