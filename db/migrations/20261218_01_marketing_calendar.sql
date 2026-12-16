-- Marketing Content Calendar (Phase 1): a workspace for the Marketing team to plan, assign, review, approve and
-- track marketing content, inside the Command Centre.
--
-- Access: only Marketing members (granted by Command Centre admins or Marketing managers) and Command Centre admins
-- can see any of it. Every rule is enforced here in the database (row-level security and checked functions), not
-- only by hiding screens. Levels:
--   manager  · everything: create/edit/archive any content, assign people, review and approve, campaigns,
--              platforms and Marketing access. Command Centre admins are managers automatically.
--   member   · view everything, create content, edit content they're assigned to / created / collaborate on,
--              update progress, add files and links, submit for review, comment.
--   approver · view everything, review submitted content: approve or request revisions (with feedback), comment.
-- Anyone named as a piece's reviewer or approver can also review it.
--
-- Each content piece is backed by a Command Centre task for its assignee ("Content: …"), so it shows in their
-- worklist and Workload; submitting it gives the reviewer a "Review: …" task. The workflow (Idea → Planned →
-- Briefing → In production → Internal review → Revisions required → Approved → Scheduled → Published → Archived) can
-- only move through the functions below: content is never Approved without a recorded approval, revisions need
-- feedback, and nothing is marked Published automatically. Every change is in the activity log.
--
-- Run once in Supabase → SQL Editor. Safe to run again.

-- ---------- Tasks made by Marketing ----------
ALTER TABLE public.cc_tasks DROP CONSTRAINT IF EXISTS cc_tasks_source_check;
ALTER TABLE public.cc_tasks ADD CONSTRAINT cc_tasks_source_check
  CHECK (source IN ('hub', 'admin', 'team', 'workflow', 'recurring', 'meeting', 'marketing'));

-- ---------- Who's in Marketing ----------
CREATE TABLE IF NOT EXISTS public.marketing_members (
  person_id uuid PRIMARY KEY REFERENCES public.cc_people(id) ON DELETE CASCADE,
  level text NOT NULL CHECK (level IN ('manager', 'member', 'approver')),
  added_by text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- The signed-in person's Marketing level: 'manager' for Command Centre admins, their level if they're a member,
-- otherwise NULL (no access at all).
CREATE OR REPLACE FUNCTION public.marketing_level() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN public.cc_is_admin() THEN 'manager'
    ELSE (SELECT m.level FROM public.marketing_members m
          JOIN public.cc_people p ON p.id = m.person_id AND p.active
          WHERE m.person_id = public.cc_my_person()) END;
$$;
CREATE OR REPLACE FUNCTION public.marketing_can_view() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT public.marketing_level() IS NOT NULL $$;
CREATE OR REPLACE FUNCTION public.marketing_is_manager() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT public.marketing_level() = 'manager' $$;

-- ---------- Platforms (admins can add more later) ----------
CREATE TABLE IF NOT EXISTS public.marketing_platforms (
  id text PRIMARY KEY CHECK (id ~ '^[a-z0-9-]{1,40}$'),
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 60),
  sort integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true
);
INSERT INTO public.marketing_platforms (id, label, sort) VALUES
  ('facebook', 'Facebook', 1), ('instagram', 'Instagram', 2), ('linkedin', 'LinkedIn', 3),
  ('youtube', 'YouTube', 4), ('tiktok', 'TikTok', 5), ('email', 'Email marketing', 6),
  ('website', 'Website / blog', 7), ('other', 'Other', 8)
ON CONFLICT (id) DO NOTHING;

-- ---------- Campaigns ----------
CREATE TABLE IF NOT EXISTS public.marketing_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 5000),
  objective text NOT NULL DEFAULT '' CHECK (length(objective) <= 2000),
  audience text NOT NULL DEFAULT '' CHECK (length(audience) <= 1000),
  start_date date,
  end_date date,
  status text NOT NULL DEFAULT 'planning' CHECK (status IN ('planning', 'active', 'completed', 'archived')),
  owner_id uuid REFERENCES public.cc_people(id) ON DELETE SET NULL,
  -- The Command Centre project it belongs to (e.g. the February 2027 Conference), if any.
  project_id text REFERENCES public.cc_projects(id) ON DELETE SET NULL,
  -- Written by hand until analytics integrations exist; never calculated or invented.
  performance text NOT NULL DEFAULT '' CHECK (length(performance) <= 5000),
  created_by uuid REFERENCES public.cc_people(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);

-- ---------- Content ----------
CREATE TABLE IF NOT EXISTS public.marketing_content (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 5000),
  campaign_id uuid REFERENCES public.marketing_campaigns(id) ON DELETE SET NULL,
  content_type text NOT NULL DEFAULT '' CHECK (length(content_type) <= 60),
  category text NOT NULL DEFAULT '' CHECK (length(category) <= 60),
  audience text NOT NULL DEFAULT '' CHECK (length(audience) <= 500),
  objective text NOT NULL DEFAULT '' CHECK (length(objective) <= 1000),
  priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  publish_date date,
  publish_time time,
  time_zone text NOT NULL DEFAULT 'Australia/Sydney' CHECK (length(time_zone) BETWEEN 1 AND 60),
  format text NOT NULL DEFAULT '' CHECK (length(format) <= 60),
  publish_url text NOT NULL DEFAULT '' CHECK (length(publish_url) <= 2000),
  caption text NOT NULL DEFAULT '' CHECK (length(caption) <= 10000),
  headline text NOT NULL DEFAULT '' CHECK (length(headline) <= 300),
  hashtags text NOT NULL DEFAULT '' CHECK (length(hashtags) <= 1000),
  cta text NOT NULL DEFAULT '' CHECK (length(cta) <= 300),
  brief text NOT NULL DEFAULT '' CHECK (length(brief) <= 10000),
  reference_links text NOT NULL DEFAULT '' CHECK (length(reference_links) <= 5000),
  creative_direction text NOT NULL DEFAULT '' CHECK (length(creative_direction) <= 5000),
  assignee_id uuid REFERENCES public.cc_people(id) ON DELETE SET NULL,
  reviewer_id uuid REFERENCES public.cc_people(id) ON DELETE SET NULL,
  approver_id uuid REFERENCES public.cc_people(id) ON DELETE SET NULL,
  due_date date,
  status text NOT NULL DEFAULT 'idea' CHECK (status IN ('idea', 'planned', 'briefing', 'in_production',
    'internal_review', 'revisions_required', 'approved', 'scheduled', 'published', 'archived')),
  revision integer NOT NULL DEFAULT 0,
  published_at timestamptz,
  archived_from text,
  -- The Command Centre tasks behind it (kept in step by the triggers below), and the event workflow task it was
  -- planned from, if any.
  task_id text REFERENCES public.cc_tasks(id) ON DELETE SET NULL,
  review_task_id text REFERENCES public.cc_tasks(id) ON DELETE SET NULL,
  source_task_id text REFERENCES public.cc_tasks(id) ON DELETE SET NULL,
  -- For later integrations (scheduling tools, platform post ids, analytics): free-form, never shown as metrics.
  external jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES public.cc_people(id) ON DELETE SET NULL,
  created_by_label text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS marketing_content_publish_idx ON public.marketing_content (publish_date);
CREATE INDEX IF NOT EXISTS marketing_content_due_idx ON public.marketing_content (due_date);
CREATE INDEX IF NOT EXISTS marketing_content_status_idx ON public.marketing_content (status);
CREATE INDEX IF NOT EXISTS marketing_content_assignee_idx ON public.marketing_content (assignee_id);
CREATE INDEX IF NOT EXISTS marketing_content_campaign_idx ON public.marketing_content (campaign_id);
CREATE UNIQUE INDEX IF NOT EXISTS marketing_content_source_task_idx ON public.marketing_content (source_task_id)
  WHERE source_task_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.marketing_content_platforms (
  content_id uuid NOT NULL REFERENCES public.marketing_content(id) ON DELETE CASCADE,
  platform_id text NOT NULL REFERENCES public.marketing_platforms(id) ON DELETE RESTRICT,
  PRIMARY KEY (content_id, platform_id)
);
CREATE INDEX IF NOT EXISTS marketing_content_platforms_platform_idx ON public.marketing_content_platforms (platform_id);

CREATE TABLE IF NOT EXISTS public.marketing_collaborators (
  content_id uuid NOT NULL REFERENCES public.marketing_content(id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES public.cc_people(id) ON DELETE CASCADE,
  PRIMARY KEY (content_id, person_id)
);

-- Review history: every submission, approval and request for revisions.
CREATE TABLE IF NOT EXISTS public.marketing_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  content_id uuid NOT NULL REFERENCES public.marketing_content(id) ON DELETE CASCADE,
  revision integer NOT NULL,
  action text NOT NULL CHECK (action IN ('submitted', 'approved', 'revisions')),
  by_person uuid REFERENCES public.cc_people(id) ON DELETE SET NULL,
  by_label text NOT NULL DEFAULT '',
  feedback text NOT NULL DEFAULT '' CHECK (length(feedback) <= 5000),
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS marketing_approvals_content_idx ON public.marketing_approvals (content_id, at);

-- Audit trail: who did what, when, with the old and new values.
CREATE TABLE IF NOT EXISTS public.marketing_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  content_id uuid REFERENCES public.marketing_content(id) ON DELETE CASCADE,
  campaign_id uuid REFERENCES public.marketing_campaigns(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (length(action) BETWEEN 1 AND 60),
  field text,
  old_value text,
  new_value text,
  by_person uuid REFERENCES public.cc_people(id) ON DELETE SET NULL,
  by_label text NOT NULL DEFAULT '',
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS marketing_activity_content_idx ON public.marketing_activity (content_id, at);
CREATE INDEX IF NOT EXISTS marketing_activity_at_idx ON public.marketing_activity (at);

CREATE TABLE IF NOT EXISTS public.marketing_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  content_id uuid NOT NULL REFERENCES public.marketing_content(id) ON DELETE CASCADE,
  person_id uuid REFERENCES public.cc_people(id) ON DELETE SET NULL,
  by_label text NOT NULL DEFAULT '',
  text text NOT NULL CHECK (length(trim(text)) BETWEEN 1 AND 4000),
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS marketing_comments_content_idx ON public.marketing_comments (content_id, at);

-- Files (in the private "marketing-files" bucket, under <content id>/) and links.
CREATE TABLE IF NOT EXISTS public.marketing_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  content_id uuid NOT NULL REFERENCES public.marketing_content(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('file', 'link')),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
  url text CHECK (url IS NULL OR (url ~* '^https?://' AND length(url) <= 2000)),
  file_path text CHECK (file_path IS NULL OR length(file_path) <= 500),
  file_size bigint,
  file_type text CHECK (file_type IS NULL OR length(file_type) <= 200),
  added_by uuid REFERENCES public.cc_people(id) ON DELETE SET NULL,
  by_label text NOT NULL DEFAULT '',
  at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'file') = (file_path IS NOT NULL)),
  CHECK ((kind = 'link') = (url IS NOT NULL)),
  CHECK (file_path IS NULL OR file_path LIKE content_id::text || '/%')
);
CREATE INDEX IF NOT EXISTS marketing_attachments_content_idx ON public.marketing_attachments (content_id);

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('marketing-files', 'marketing-files', false, 52428800)
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit;

-- ---------- Permission checks on a piece of content ----------
-- Edit: managers, or members who are its assignee, creator or a collaborator.
CREATE OR REPLACE FUNCTION public.marketing_can_edit(p_content uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.marketing_is_manager() OR (public.marketing_level() = 'member' AND EXISTS (
    SELECT 1 FROM public.marketing_content c WHERE c.id = p_content AND c.status <> 'archived' AND (
      c.assignee_id = public.cc_my_person() OR c.created_by = public.cc_my_person()
      OR EXISTS (SELECT 1 FROM public.marketing_collaborators x
                 WHERE x.content_id = c.id AND x.person_id = public.cc_my_person()))));
$$;
-- Review: managers, approvers, and whoever is named as its reviewer or approver (if they're in Marketing).
CREATE OR REPLACE FUNCTION public.marketing_can_review(p_content uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.marketing_level() IN ('manager', 'approver') OR (public.marketing_can_view() AND EXISTS (
    SELECT 1 FROM public.marketing_content c WHERE c.id = p_content
      AND public.cc_my_person() IN (c.reviewer_id, c.approver_id)));
$$;

-- ---------- Access rules ----------
ALTER TABLE public.marketing_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_platforms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_content ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_content_platforms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_collaborators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_attachments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS mk_read ON public.marketing_members;
CREATE POLICY mk_read ON public.marketing_members FOR SELECT TO authenticated USING (public.marketing_can_view());
DROP POLICY IF EXISTS mk_manage ON public.marketing_members;
CREATE POLICY mk_manage ON public.marketing_members FOR ALL TO authenticated
  USING (public.marketing_is_manager()) WITH CHECK (public.marketing_is_manager());

DROP POLICY IF EXISTS mk_read ON public.marketing_platforms;
CREATE POLICY mk_read ON public.marketing_platforms FOR SELECT TO authenticated USING (public.marketing_can_view());
DROP POLICY IF EXISTS mk_manage ON public.marketing_platforms;
CREATE POLICY mk_manage ON public.marketing_platforms FOR ALL TO authenticated
  USING (public.marketing_is_manager()) WITH CHECK (public.marketing_is_manager());

DROP POLICY IF EXISTS mk_read ON public.marketing_campaigns;
CREATE POLICY mk_read ON public.marketing_campaigns FOR SELECT TO authenticated USING (public.marketing_can_view());
DROP POLICY IF EXISTS mk_manage ON public.marketing_campaigns;
CREATE POLICY mk_manage ON public.marketing_campaigns FOR ALL TO authenticated
  USING (public.marketing_is_manager()) WITH CHECK (public.marketing_is_manager());

DROP POLICY IF EXISTS mk_read ON public.marketing_content;
CREATE POLICY mk_read ON public.marketing_content FOR SELECT TO authenticated USING (public.marketing_can_view());
DROP POLICY IF EXISTS mk_add ON public.marketing_content;
CREATE POLICY mk_add ON public.marketing_content FOR INSERT TO authenticated
  WITH CHECK (public.marketing_level() IN ('manager', 'member') AND status IN ('idea', 'planned', 'briefing', 'in_production')
              AND revision = 0 AND published_at IS NULL AND task_id IS NULL AND review_task_id IS NULL);
DROP POLICY IF EXISTS mk_edit ON public.marketing_content;
CREATE POLICY mk_edit ON public.marketing_content FOR UPDATE TO authenticated
  USING (public.marketing_can_edit(id)) WITH CHECK (public.marketing_can_view());
DROP POLICY IF EXISTS mk_delete ON public.marketing_content;
CREATE POLICY mk_delete ON public.marketing_content FOR DELETE TO authenticated USING (public.marketing_is_manager());

DROP POLICY IF EXISTS mk_read ON public.marketing_content_platforms;
CREATE POLICY mk_read ON public.marketing_content_platforms FOR SELECT TO authenticated USING (public.marketing_can_view());
DROP POLICY IF EXISTS mk_edit ON public.marketing_content_platforms;
CREATE POLICY mk_edit ON public.marketing_content_platforms FOR ALL TO authenticated
  USING (public.marketing_can_edit(content_id)) WITH CHECK (public.marketing_can_edit(content_id));

DROP POLICY IF EXISTS mk_read ON public.marketing_collaborators;
CREATE POLICY mk_read ON public.marketing_collaborators FOR SELECT TO authenticated USING (public.marketing_can_view());
DROP POLICY IF EXISTS mk_edit ON public.marketing_collaborators;
CREATE POLICY mk_edit ON public.marketing_collaborators FOR ALL TO authenticated
  USING (public.marketing_is_manager()) WITH CHECK (public.marketing_is_manager());

-- History and the audit trail are written only by the functions and triggers here.
DROP POLICY IF EXISTS mk_read ON public.marketing_approvals;
CREATE POLICY mk_read ON public.marketing_approvals FOR SELECT TO authenticated USING (public.marketing_can_view());
DROP POLICY IF EXISTS mk_read ON public.marketing_activity;
CREATE POLICY mk_read ON public.marketing_activity FOR SELECT TO authenticated USING (public.marketing_can_view());

DROP POLICY IF EXISTS mk_read ON public.marketing_comments;
CREATE POLICY mk_read ON public.marketing_comments FOR SELECT TO authenticated USING (public.marketing_can_view());
DROP POLICY IF EXISTS mk_add ON public.marketing_comments;
CREATE POLICY mk_add ON public.marketing_comments FOR INSERT TO authenticated
  WITH CHECK (public.marketing_can_view() AND person_id = public.cc_my_person());
DROP POLICY IF EXISTS mk_remove ON public.marketing_comments;
CREATE POLICY mk_remove ON public.marketing_comments FOR DELETE TO authenticated
  USING (public.marketing_is_manager() OR person_id = public.cc_my_person());

DROP POLICY IF EXISTS mk_read ON public.marketing_attachments;
CREATE POLICY mk_read ON public.marketing_attachments FOR SELECT TO authenticated USING (public.marketing_can_view());
DROP POLICY IF EXISTS mk_add ON public.marketing_attachments;
CREATE POLICY mk_add ON public.marketing_attachments FOR INSERT TO authenticated
  WITH CHECK (public.marketing_can_edit(content_id) AND added_by = public.cc_my_person());
DROP POLICY IF EXISTS mk_remove ON public.marketing_attachments;
CREATE POLICY mk_remove ON public.marketing_attachments FOR DELETE TO authenticated
  USING (public.marketing_is_manager() OR (added_by = public.cc_my_person() AND public.marketing_can_edit(content_id)));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.marketing_members, public.marketing_platforms, public.marketing_campaigns,
  public.marketing_content, public.marketing_content_platforms, public.marketing_collaborators, public.marketing_comments,
  public.marketing_attachments TO authenticated;
GRANT SELECT ON public.marketing_approvals, public.marketing_activity TO authenticated;

-- Files: Marketing members read; whoever can edit the piece adds; managers or the uploader remove.
DROP POLICY IF EXISTS marketing_files_read ON storage.objects;
CREATE POLICY marketing_files_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'marketing-files' AND public.marketing_can_view());
DROP POLICY IF EXISTS marketing_files_add ON storage.objects;
CREATE POLICY marketing_files_add ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'marketing-files' AND split_part(name, '/', 1) ~ '^[0-9a-f-]{36}$'
              AND public.marketing_can_edit(split_part(name, '/', 1)::uuid));
DROP POLICY IF EXISTS marketing_files_remove ON storage.objects;
CREATE POLICY marketing_files_remove ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'marketing-files' AND (public.marketing_is_manager() OR owner_id = auth.uid()::text));

-- Marketing's Command Centre tasks ("Content: …", "Review: …") are only visible to their assignee, Marketing
-- members and admins; every other task keeps the usual team-wide read rule.
DROP POLICY IF EXISTS cc_team_read ON public.cc_tasks;
CREATE POLICY cc_team_read ON public.cc_tasks FOR SELECT TO authenticated
  USING (public.cc_my_person() IS NOT NULL AND NOT restricted AND NOT removed
         AND (source <> 'marketing' OR person_id = public.cc_my_person() OR public.marketing_can_view()));

-- ---------- Content rules on every insert / update ----------
-- The workflow fields (status, revision, published date, linked tasks) only change through the functions below;
-- only managers assign people (members can when they first create a piece).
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
      -- (The linked tasks may be cleared, e.g. when an admin deletes the task; never pointed elsewhere.)
      OR (NEW.task_id IS DISTINCT FROM OLD.task_id AND NEW.task_id IS NOT NULL)
      OR (NEW.review_task_id IS DISTINCT FROM OLD.review_task_id AND NEW.review_task_id IS NOT NULL)
      OR (NEW.source_task_id IS DISTINCT FROM OLD.source_task_id AND NEW.source_task_id IS NOT NULL)
      OR (NEW.created_by IS DISTINCT FROM OLD.created_by AND NEW.created_by IS NOT NULL)) THEN
    RAISE EXCEPTION 'Use the workflow buttons to change the status.';
  END IF;
  -- Once submitted or approved, what was reviewed can't change: the copy is locked until it goes back to production
  -- (which needs a new approval). Dates, the live link, priority and campaign can still change.
  IF NOT via_fn AND OLD.status IN ('internal_review', 'approved', 'scheduled', 'published') AND (
      NEW.title, NEW.description, NEW.caption, NEW.headline, NEW.hashtags, NEW.cta, NEW.brief,
      NEW.creative_direction, NEW.reference_links, NEW.content_type, NEW.format)
    IS DISTINCT FROM (OLD.title, OLD.description, OLD.caption, OLD.headline, OLD.hashtags, OLD.cta, OLD.brief,
      OLD.creative_direction, OLD.reference_links, OLD.content_type, OLD.format) THEN
    RAISE EXCEPTION 'This content is in review or approved, so its copy is locked. Use "Change it (needs approval again)" to edit it.';
  END IF;
  IF NOT via_fn AND NOT public.marketing_is_manager() AND (NEW.assignee_id IS DISTINCT FROM OLD.assignee_id
      OR NEW.reviewer_id IS DISTINCT FROM OLD.reviewer_id OR NEW.approver_id IS DISTINCT FROM OLD.approver_id) THEN
    RAISE EXCEPTION 'Only Marketing managers can change who it''s assigned to or who reviews it.';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS marketing_content_guard ON public.marketing_content;
CREATE TRIGGER marketing_content_guard BEFORE INSERT OR UPDATE ON public.marketing_content
  FOR EACH ROW EXECUTE FUNCTION public.marketing_content_guard();

-- Audit trail for content.
CREATE OR REPLACE FUNCTION public.marketing_log(p_content uuid, p_action text, p_field text, p_old text, p_new text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.marketing_activity (content_id, action, field, old_value, new_value, by_person, by_label)
  VALUES (p_content, p_action, p_field, left(p_old, 2000), left(p_new, 2000), public.cc_my_person(), public.cc_by_label());
$$;

CREATE OR REPLACE FUNCTION public.marketing_person_name(p uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT name FROM public.cc_people WHERE id = p $$;

CREATE OR REPLACE FUNCTION public.marketing_content_audit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE f text; o text; n text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.marketing_log(NEW.id, 'created', NULL, NULL, NEW.title);
    RETURN NULL;
  END IF;
  FOR f, o, n IN SELECT * FROM (VALUES
      ('title', OLD.title, NEW.title),
      ('publish date', OLD.publish_date::text, NEW.publish_date::text),
      ('publish time', OLD.publish_time::text, NEW.publish_time::text),
      ('due date', OLD.due_date::text, NEW.due_date::text),
      ('priority', OLD.priority, NEW.priority),
      ('campaign', (SELECT name FROM public.marketing_campaigns WHERE id = OLD.campaign_id),
                   (SELECT name FROM public.marketing_campaigns WHERE id = NEW.campaign_id)),
      ('assigned to', public.marketing_person_name(OLD.assignee_id), public.marketing_person_name(NEW.assignee_id)),
      ('reviewer', public.marketing_person_name(OLD.reviewer_id), public.marketing_person_name(NEW.reviewer_id)),
      ('approver', public.marketing_person_name(OLD.approver_id), public.marketing_person_name(NEW.approver_id)),
      ('caption', OLD.caption, NEW.caption),
      ('publishing link', OLD.publish_url, NEW.publish_url)) v(f, o, n)
  LOOP
    IF o IS DISTINCT FROM n THEN
      PERFORM public.marketing_log(NEW.id,
        CASE f WHEN 'assigned to' THEN CASE WHEN o IS NULL THEN 'assigned' ELSE 'reassigned' END
               WHEN 'due date' THEN 'deadline changed' WHEN 'publish date' THEN 'rescheduled' ELSE 'updated' END,
        f, o, n);
    END IF;
  END LOOP;
  IF OLD.status IS DISTINCT FROM NEW.status THEN
    PERFORM public.marketing_log(NEW.id, 'status', 'status', OLD.status, NEW.status);
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS marketing_content_audit ON public.marketing_content;
CREATE TRIGGER marketing_content_audit AFTER INSERT OR UPDATE ON public.marketing_content
  FOR EACH ROW EXECUTE FUNCTION public.marketing_content_audit();

-- ---------- Keep the Command Centre tasks in step ----------
-- "Content: …" for the assignee: open while the piece is being made, done once it's approved (or later),
-- reopened if revisions are needed, removed when archived. Due on the due date (else the publish date).
CREATE OR REPLACE FUNCTION public.marketing_sync_tasks() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE tid text := 'mk-' || NEW.id::text; proj text; task_status text; t public.cc_tasks;
  pri text := CASE NEW.priority WHEN 'urgent' THEN 'critical' WHEN 'high' THEN 'high' WHEN 'low' THEN 'low' ELSE 'normal' END;
  v_due date := coalesce(NEW.due_date, NEW.publish_date);
  who text := public.cc_by_label();
BEGIN
  SELECT project_id INTO proj FROM public.marketing_campaigns WHERE id = NEW.campaign_id;
  task_status := CASE
    WHEN NEW.status IN ('approved', 'scheduled', 'published') THEN 'done'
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
DROP TRIGGER IF EXISTS marketing_sync_tasks ON public.marketing_content;
CREATE TRIGGER marketing_sync_tasks AFTER INSERT OR UPDATE OF title, assignee_id, due_date, publish_date, priority,
  status, campaign_id ON public.marketing_content
  FOR EACH ROW EXECUTE FUNCTION public.marketing_sync_tasks();

-- ---------- Workflow ----------
-- Simple moves (planning stages, scheduling, back to production). Review, approval, publishing and archiving have
-- their own functions below.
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
  IF NOT public.marketing_can_edit(p_content) THEN
    RAISE EXCEPTION 'Only its assignee, creator, collaborators or a Marketing manager can change this.';
  END IF;
  ok := (c.status IN ('idea', 'planned', 'briefing', 'in_production', 'revisions_required')
           AND p_to IN ('idea', 'planned', 'briefing', 'in_production'))
     OR (c.status = 'approved' AND p_to = 'scheduled')
     OR (c.status = 'scheduled' AND p_to = 'approved')
     OR (c.status IN ('approved', 'scheduled') AND p_to = 'in_production')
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

-- Submit for review: needs a title, a platform, a publish date, someone assigned and someone to review it.
-- Gives the reviewer (or, without one, the approver) a "Review: …" task.
CREATE OR REPLACE FUNCTION public.marketing_submit(p_content uuid, p_note text DEFAULT '')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.marketing_content; rev integer; who_reviews uuid; rtid text; who text := public.cc_by_label();
  missing text[] := '{}';
BEGIN
  SELECT * INTO c FROM public.marketing_content WHERE id = p_content FOR UPDATE;
  IF NOT FOUND OR NOT public.marketing_can_view() THEN RAISE EXCEPTION 'Content not found'; END IF;
  IF NOT public.marketing_can_edit(p_content) THEN
    RAISE EXCEPTION 'Only its assignee, creator, collaborators or a Marketing manager can submit it.';
  END IF;
  IF c.status NOT IN ('idea', 'planned', 'briefing', 'in_production', 'revisions_required') THEN
    RAISE EXCEPTION 'Only content in progress can be submitted (this one is %).', replace(c.status, '_', ' ');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.marketing_content_platforms WHERE content_id = p_content) THEN
    missing := missing || 'a platform'::text; END IF;
  IF c.publish_date IS NULL THEN missing := missing || 'a publish date'::text; END IF;
  IF c.assignee_id IS NULL THEN missing := missing || 'who it''s assigned to'::text; END IF;
  who_reviews := coalesce(c.reviewer_id, c.approver_id);
  IF who_reviews IS NULL THEN missing := missing || 'a reviewer or approver'::text; END IF;
  IF cardinality(missing) > 0 THEN
    RAISE EXCEPTION 'Before submitting, add %.', array_to_string(missing, ', ');
  END IF;
  rev := c.revision + 1;
  PERFORM set_config('marketing.via_fn', 'on', true);
  -- Close a review task left from an earlier round.
  IF c.review_task_id IS NOT NULL THEN
    UPDATE public.cc_tasks SET removed = true, removed_at = now(), removed_by = 'Marketing: resubmitted', updated_by = who
    WHERE id = c.review_task_id AND status <> 'done' AND NOT removed;
  END IF;
  rtid := 'mk-' || p_content::text || '-review-' || rev;
  INSERT INTO public.cc_tasks (id, title, description, person_id, project_id, due, original_due, status, priority,
    source, source_ref, source_label, owner_role, updated_by)
  VALUES (rtid, left('Review: ' || c.title || CASE WHEN rev > 1 THEN ' (revision ' || rev || ')' ELSE '' END, 300),
    'Open it in Marketing › Approvals to approve it or request revisions.', who_reviews,
    (SELECT project_id FROM public.marketing_campaigns WHERE id = c.campaign_id),
    greatest(current_date, least(coalesce(c.due_date, c.publish_date), coalesce(c.publish_date, c.due_date)) ),
    greatest(current_date, least(coalesce(c.due_date, c.publish_date), coalesce(c.publish_date, c.due_date)) ),
    'not_started', CASE c.priority WHEN 'urgent' THEN 'critical' WHEN 'high' THEN 'high' WHEN 'low' THEN 'low' ELSE 'normal' END,
    'marketing', p_content::text, 'Marketing review', 'Marketing', who)
  ON CONFLICT (id) DO UPDATE SET removed = false, removed_at = NULL, removed_by = '', status = 'not_started',
    person_id = EXCLUDED.person_id, due = EXCLUDED.due, updated_by = who;
  INSERT INTO public.cc_activity (task_id, text, by_label, as_admin)
  VALUES (rtid, 'Submitted for review in Marketing', who, public.cc_is_admin());
  UPDATE public.marketing_content SET status = 'internal_review', revision = rev, review_task_id = rtid WHERE id = p_content;
  PERFORM set_config('marketing.via_fn', 'off', true);
  INSERT INTO public.marketing_approvals (content_id, revision, action, by_person, by_label, feedback)
  VALUES (p_content, rev, 'submitted', public.cc_my_person(), who, left(coalesce(trim(p_note), ''), 5000));
END $$;

-- Review: approve, or request revisions (feedback required). The only way content becomes Approved.
CREATE OR REPLACE FUNCTION public.marketing_review(p_content uuid, p_decision text, p_feedback text DEFAULT '')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.marketing_content; fb text := coalesce(trim(p_feedback), ''); who text := public.cc_by_label();
BEGIN
  SELECT * INTO c FROM public.marketing_content WHERE id = p_content FOR UPDATE;
  IF NOT FOUND OR NOT public.marketing_can_view() THEN RAISE EXCEPTION 'Content not found'; END IF;
  IF p_decision NOT IN ('approved', 'revisions') THEN RAISE EXCEPTION 'Approve or request revisions.'; END IF;
  IF c.status <> 'internal_review' THEN RAISE EXCEPTION 'This content isn''t waiting for review.'; END IF;
  IF NOT public.marketing_can_review(p_content) THEN
    RAISE EXCEPTION 'Only its reviewer or approver, a Marketing approver or a manager can review it.';
  END IF;
  -- Nobody approves their own work, unless they're a manager.
  IF p_decision = 'approved' AND c.assignee_id = public.cc_my_person() AND NOT public.marketing_is_manager() THEN
    RAISE EXCEPTION 'Someone else needs to approve your own content.';
  END IF;
  IF p_decision = 'revisions' AND fb = '' THEN RAISE EXCEPTION 'Say what needs to change.'; END IF;
  INSERT INTO public.marketing_approvals (content_id, revision, action, by_person, by_label, feedback)
  VALUES (p_content, c.revision, p_decision, public.cc_my_person(), who, left(fb, 5000));
  PERFORM set_config('marketing.via_fn', 'on', true);
  UPDATE public.marketing_content SET status = CASE WHEN p_decision = 'approved' THEN 'approved' ELSE 'revisions_required' END
  WHERE id = p_content;
  IF c.review_task_id IS NOT NULL THEN
    UPDATE public.cc_tasks SET status = 'done', status_at = now(), completed_at = now(),
      completed_by = who, updated_by = who, updated_at = now()
    WHERE id = c.review_task_id AND status <> 'done';
    INSERT INTO public.cc_activity (task_id, text, by_label, as_admin)
    VALUES (c.review_task_id, CASE WHEN p_decision = 'approved' THEN 'Approved in Marketing'
            ELSE 'Revisions requested in Marketing: ' || left(fb, 400) END, who, public.cc_is_admin());
  END IF;
  PERFORM set_config('marketing.via_fn', 'off', true);
END $$;

-- Mark as published (approved or scheduled content only): records when it actually went out, and the live link.
CREATE OR REPLACE FUNCTION public.marketing_publish(p_content uuid, p_url text DEFAULT '', p_at timestamptz DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.marketing_content; u text := coalesce(trim(p_url), '');
BEGIN
  SELECT * INTO c FROM public.marketing_content WHERE id = p_content FOR UPDATE;
  IF NOT FOUND OR NOT public.marketing_can_view() THEN RAISE EXCEPTION 'Content not found'; END IF;
  IF NOT public.marketing_can_edit(p_content) THEN
    RAISE EXCEPTION 'Only its assignee, creator, collaborators or a Marketing manager can mark it published.';
  END IF;
  IF c.status NOT IN ('approved', 'scheduled') THEN RAISE EXCEPTION 'Only approved or scheduled content can be published.'; END IF;
  IF u <> '' AND u !~* '^https?://' THEN RAISE EXCEPTION 'Links start with https://'; END IF;
  IF p_at IS NOT NULL AND p_at > now() + interval '1 hour' THEN RAISE EXCEPTION 'The published date can''t be in the future.'; END IF;
  PERFORM set_config('marketing.via_fn', 'on', true);
  UPDATE public.marketing_content SET status = 'published', published_at = coalesce(p_at, now()),
    publish_url = CASE WHEN u <> '' THEN u ELSE publish_url END
  WHERE id = p_content;
  PERFORM set_config('marketing.via_fn', 'off', true);
END $$;

-- Archive (managers) and restore to where it was.
CREATE OR REPLACE FUNCTION public.marketing_archive(p_content uuid, p_restore boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.marketing_content;
BEGIN
  SELECT * INTO c FROM public.marketing_content WHERE id = p_content FOR UPDATE;
  IF NOT FOUND OR NOT public.marketing_can_view() THEN RAISE EXCEPTION 'Content not found'; END IF;
  IF NOT public.marketing_is_manager() THEN RAISE EXCEPTION 'Only Marketing managers can archive content.'; END IF;
  PERFORM set_config('marketing.via_fn', 'on', true);
  IF p_restore THEN
    IF c.status <> 'archived' THEN RETURN; END IF;
    UPDATE public.marketing_content SET status = coalesce(c.archived_from, 'idea'), archived_from = NULL WHERE id = p_content;
  ELSIF c.status <> 'archived' THEN
    UPDATE public.marketing_content SET status = 'archived', archived_from = c.status WHERE id = p_content;
    IF c.review_task_id IS NOT NULL THEN
      UPDATE public.cc_tasks SET removed = true, removed_at = now(), removed_by = 'Marketing: content archived'
      WHERE id = c.review_task_id AND status <> 'done' AND NOT removed;
    END IF;
  END IF;
  PERFORM set_config('marketing.via_fn', 'off', true);
END $$;

-- Collaborators (managers, or the piece's editors adding/removing themselves isn't needed: managers only).
-- Platforms on a piece: set the whole list at once.
CREATE OR REPLACE FUNCTION public.marketing_set_platforms(p_content uuid, p_platforms text[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE old text;
BEGIN
  IF NOT public.marketing_can_edit(p_content) THEN RAISE EXCEPTION 'You can''t edit this content.'; END IF;
  IF EXISTS (SELECT 1 FROM public.marketing_content WHERE id = p_content
             AND status IN ('internal_review', 'approved', 'scheduled', 'published')) THEN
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

CREATE OR REPLACE FUNCTION public.marketing_set_collaborators(p_content uuid, p_people uuid[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.marketing_is_manager() OR (public.marketing_can_edit(p_content) AND EXISTS (
      SELECT 1 FROM public.marketing_content WHERE id = p_content AND created_by = public.cc_my_person()))) THEN
    RAISE EXCEPTION 'Only Marketing managers (or whoever created it) can change collaborators.';
  END IF;
  DELETE FROM public.marketing_collaborators WHERE content_id = p_content AND NOT (person_id = ANY (coalesce(p_people, '{}')));
  INSERT INTO public.marketing_collaborators (content_id, person_id)
  SELECT p_content, x FROM unnest(coalesce(p_people, '{}')) x ON CONFLICT DO NOTHING;
  PERFORM public.marketing_log(p_content, 'updated', 'collaborators', NULL,
    (SELECT string_agg(name, ', ' ORDER BY name) FROM public.cc_people WHERE id = ANY (coalesce(p_people, '{}'))));
END $$;

-- Add a file or link (the file must already be uploaded to marketing-files/<content id>/…).
CREATE OR REPLACE FUNCTION public.marketing_add_attachment(p_content uuid, p_kind text, p_name text, p_url text,
  p_file_path text, p_file_size bigint, p_file_type text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE new_id uuid;
BEGIN
  IF NOT public.marketing_can_edit(p_content) THEN RAISE EXCEPTION 'You can''t add files to this content.'; END IF;
  IF p_kind = 'file' AND NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'marketing-files' AND name = p_file_path) THEN
    RAISE EXCEPTION 'The file did not finish uploading. Try again.';
  END IF;
  INSERT INTO public.marketing_attachments (content_id, kind, name, url, file_path, file_size, file_type, added_by, by_label)
  VALUES (p_content, p_kind, left(trim(p_name), 200), CASE WHEN p_kind = 'link' THEN trim(p_url) END,
          CASE WHEN p_kind = 'file' THEN p_file_path END, p_file_size, left(p_file_type, 200),
          public.cc_my_person(), public.cc_by_label())
  RETURNING id INTO new_id;
  PERFORM public.marketing_log(p_content, 'file added', 'attachments', NULL, left(trim(p_name), 200));
  RETURN new_id;
END $$;

-- Event workflow content (social, email, graphics, video steps from approved event projects) for the Marketing
-- calendar. Read-only; Marketing members see them even when the task isn't theirs.
CREATE OR REPLACE FUNCTION public.marketing_event_tasks(p_from date, p_to date)
RETURNS TABLE (id text, title text, due date, status text, component text, person_id uuid, person_name text,
               project_id text, project_name text, planned uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT t.id, t.title, t.due, t.status, t.component, t.person_id, p.name, t.project_id, pr.name,
         (SELECT c.id FROM public.marketing_content c WHERE c.source_task_id = t.id)
  FROM public.cc_tasks t
  LEFT JOIN public.cc_people p ON p.id = t.person_id
  LEFT JOIN public.cc_projects pr ON pr.id = t.project_id
  WHERE public.marketing_can_view() AND NOT t.removed AND NOT t.restricted AND t.source = 'workflow'
    AND t.component IN ('SOC', 'EML', 'GFX', 'REC') AND t.due BETWEEN p_from AND p_to
  ORDER BY t.due, t.title
  LIMIT 2000;
$$;

-- Plan an event workflow step as a Marketing content piece (linked to it, so it isn't listed twice).
CREATE OR REPLACE FUNCTION public.marketing_plan_from_task(p_task text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.cc_tasks; new_id uuid; plat text;
BEGIN
  IF public.marketing_level() NOT IN ('manager', 'member') THEN RAISE EXCEPTION 'Only Marketing members can plan content.'; END IF;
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

REVOKE ALL ON FUNCTION public.marketing_level(), public.marketing_can_view(), public.marketing_is_manager(),
  public.marketing_can_edit(uuid), public.marketing_can_review(uuid), public.marketing_log(uuid, text, text, text, text),
  public.marketing_person_name(uuid), public.marketing_set_status(uuid, text, text), public.marketing_submit(uuid, text),
  public.marketing_review(uuid, text, text), public.marketing_publish(uuid, text, timestamptz),
  public.marketing_archive(uuid, boolean), public.marketing_set_platforms(uuid, text[]),
  public.marketing_set_collaborators(uuid, uuid[]),
  public.marketing_add_attachment(uuid, text, text, text, text, bigint, text),
  public.marketing_event_tasks(date, date), public.marketing_plan_from_task(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.marketing_level(), public.marketing_can_view(), public.marketing_is_manager(),
  public.marketing_can_edit(uuid), public.marketing_can_review(uuid), public.marketing_set_status(uuid, text, text),
  public.marketing_submit(uuid, text), public.marketing_review(uuid, text, text),
  public.marketing_publish(uuid, text, timestamptz), public.marketing_archive(uuid, boolean),
  public.marketing_set_platforms(uuid, text[]), public.marketing_set_collaborators(uuid, uuid[]),
  public.marketing_add_attachment(uuid, text, text, text, text, bigint, text),
  public.marketing_event_tasks(date, date), public.marketing_plan_from_task(text) TO authenticated;
