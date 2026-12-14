-- ALL-IN-ONE: every SQL update from 11 and 14 Dec 2026, in the right order, in one go.
-- Paste the whole file into the Supabase SQL editor and run it once. It's one transaction: if anything fails,
-- nothing is changed (send me the error). Every part is safe to run again, so it doesn't matter which of the
-- separate files you already ran. (The meeting webhook's n8n address and secret are not in here: they're set once,
-- by hand, as described in 20261211_01.)
--   1. 20261211_01_cc_meeting_transcripts
--   2. 20261211_02_cc_task_work_refs
--   3. 20261211_03_cc_meetings_sent_by_app
--   4. 20261211_04_cc_meeting_reply_token
--   5. 20261211_05_cc_meetings_for_team
--   6. 20261211_06_leave_decline_by_email
--   7. 20261211_07_leave_tracker
--   8. 20261211_08_leave_admin
--   9. 20261211_job_descriptions_update
--  10. 20261211_a_team_workflow
--  11. 20261211_workflows_over_sheet_office_closure
--  12. 20261211_09_no_tasks_while_office_closed
--  13. 20261214_email_main_tasks
--  14. 20261214_01_cc_main_holder_waits
--  15. 20261214_calendar_event_times
--  16. 20261214_nsw_public_holidays_2027
--  17. 20261214_ai_friday_2027
--  18. 20261214_ai_friday_speaker
--  19. 20261214_02_leave_by_series
--  20. 20261214_03_workflow_automatic_tasks
-- Not included: the test data cleanup (check its preview first: db/cleanup) and team birthdays (sent separately).
-- The result at the end is a short check of what's in place.

BEGIN;


-- ==================== 1. 20261211_01_cc_meeting_transcripts.sql ====================

-- Meeting transcripts → tasks (Command Centre › Meetings, admins only).
-- An admin uploads a transcript. The database sends it to an n8n workflow, whose AI agent (via OpenRouter) finds the action items and
-- calls cc_meeting_result() with suggested tasks (who, what, when, and the quote it came from). The admin reviews and
-- edits the suggestions in the app and creates the tasks. Team members only ever see their own tasks (with the
-- meeting's name and quote), never the transcript.
-- The n8n address and secret live in app_webhooks (locked; see step 2 at the end). Safe to re-run.

CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS public.app_webhooks (
  name text PRIMARY KEY,
  url text NOT NULL CHECK (url ~* '^https://'),
  secret_header text NOT NULL DEFAULT 'x-webhook-secret',
  secret text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.app_webhooks ENABLE ROW LEVEL SECURITY;  -- no policies: nobody can read it through the API
REVOKE ALL ON public.app_webhooks FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.cc_meetings (
  id            text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  title         text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  meeting_date  date NOT NULL,
  file_name     text NOT NULL DEFAULT '',
  transcript    text NOT NULL CHECK (length(transcript) BETWEEN 1 AND 600000),
  -- processing: sent to n8n · ready: suggestions back · failed: n8n reported an error · done: tasks created
  status        text NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'ready', 'failed', 'done')),
  error         text,
  summary       text,
  suggestions   jsonb,
  sent_at       timestamptz,
  processed_at  timestamptz,
  created_by    text NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.cc_meetings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS cc_meetings_admin ON public.cc_meetings;
CREATE POLICY cc_meetings_admin ON public.cc_meetings FOR ALL TO authenticated
  USING (public.cc_is_admin()) WITH CHECK (public.cc_is_admin());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cc_meetings TO authenticated;

-- Tasks remember which meeting they came from.
ALTER TABLE public.cc_tasks ADD COLUMN IF NOT EXISTS meeting_id text REFERENCES public.cc_meetings(id) ON DELETE SET NULL;
ALTER TABLE public.cc_tasks DROP CONSTRAINT IF EXISTS cc_tasks_source_check;
ALTER TABLE public.cc_tasks ADD CONSTRAINT cc_tasks_source_check
  CHECK (source IN ('hub', 'admin', 'team', 'workflow', 'recurring', 'meeting'));

-- Send a meeting to n8n when it's added, or when an admin asks to try again (status set back to 'processing').
CREATE OR REPLACE FUNCTION public.send_meeting_webhook() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  hook public.app_webhooks;
BEGIN
  IF NEW.status <> 'processing' OR (TG_OP = 'UPDATE' AND OLD.status = 'processing') THEN RETURN NEW; END IF;
  SELECT * INTO hook FROM public.app_webhooks WHERE name = 'meeting_tasks';
  IF NOT FOUND THEN
    NEW.status := 'failed';
    NEW.error := 'The n8n connection for meeting transcripts isn''t set up yet (app_webhooks: meeting_tasks).';
    RETURN NEW;
  END IF;
  PERFORM net.http_post(
    url := hook.url,
    body := jsonb_build_object(
      'meeting_id', NEW.id,
      'title', NEW.title,
      'meeting_date', NEW.meeting_date,
      'transcript', NEW.transcript,
      -- Who can be given work: active people with their job title and roles.
      'people', (
        SELECT coalesce(jsonb_agg(jsonb_build_object(
                 'id', p.id, 'name', p.name, 'title', coalesce(p.role_title, ''),
                 'roles', (SELECT coalesce(jsonb_agg(r.title ORDER BY r.sort), '[]'::jsonb)
                           FROM public.cc_roles r WHERE r.active AND p.id IN (r.person_id, r.backup_person_id)))
               ORDER BY p.name), '[]'::jsonb)
        FROM public.cc_people p WHERE coalesce(p.active, true))),
    headers := jsonb_build_object('Content-Type', 'application/json', hook.secret_header, hook.secret),
    timeout_milliseconds := 10000);
  NEW.sent_at := now();
  NEW.error := NULL;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  NEW.status := 'failed';
  NEW.error := 'Could not send the transcript to n8n: ' || SQLERRM;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.send_meeting_webhook() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS meeting_webhook ON public.cc_meetings;
CREATE TRIGGER meeting_webhook BEFORE INSERT OR UPDATE OF status ON public.cc_meetings
  FOR EACH ROW EXECUTE FUNCTION public.send_meeting_webhook();

-- n8n calls this (with the Supabase service key) to hand back the suggested tasks, or an error.
-- p_tasks: [{ title, details, person_id (a cc_people id or null), owner_hint, due (YYYY-MM-DD or null),
--             priority (critical|high|normal|low), quote }]
CREATE OR REPLACE FUNCTION public.cc_meeting_result(p_meeting text, p_tasks jsonb, p_summary text DEFAULT NULL,
                                                    p_error text DEFAULT NULL) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  clean jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.cc_meetings WHERE id = p_meeting) THEN RAISE EXCEPTION 'Unknown meeting.'; END IF;
  IF p_error IS NOT NULL THEN
    UPDATE public.cc_meetings SET status = 'failed', error = left(p_error, 1000), processed_at = now(), updated_at = now()
    WHERE id = p_meeting;
    RETURN 'failed';
  END IF;
  IF jsonb_typeof(p_tasks) <> 'array' THEN RAISE EXCEPTION 'p_tasks must be a list.'; END IF;
  -- Keep only well-formed items; drop a person id that isn't on the team list.
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'title', left(trim(t->>'title'), 300),
           'details', left(coalesce(t->>'details', ''), 4000),
           'person_id', CASE WHEN EXISTS (SELECT 1 FROM public.cc_people p WHERE p.id::text = t->>'person_id')
                             THEN t->>'person_id' END,
           'owner_hint', left(coalesce(t->>'owner_hint', ''), 200),
           'due', CASE WHEN coalesce(t->>'due', '') ~ '^\d{4}-\d{2}-\d{2}$' THEN t->>'due' END,
           'priority', CASE WHEN t->>'priority' IN ('critical', 'high', 'normal', 'low') THEN t->>'priority' ELSE 'normal' END,
           'quote', left(coalesce(t->>'quote', ''), 600))), '[]'::jsonb)
    INTO clean
  FROM jsonb_array_elements(p_tasks) t
  WHERE jsonb_typeof(t) = 'object' AND coalesce(trim(t->>'title'), '') <> '';
  UPDATE public.cc_meetings
  SET status = 'ready', suggestions = clean, summary = left(p_summary, 2000), error = NULL,
      processed_at = now(), updated_at = now()
  WHERE id = p_meeting;
  RETURN 'ready';
END $$;
REVOKE ALL ON FUNCTION public.cc_meeting_result(text, jsonb, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cc_meeting_result(text, jsonb, text, text) TO service_role;

-- Check
SELECT count(*) AS meetings FROM public.cc_meetings;

-- 2. Connect n8n. Run this part once with your own values (they aren't stored in the code). Use a long random secret
--    and put the same one in the n8n workflow's Webhook node (Header Auth credential):
--
-- INSERT INTO public.app_webhooks (name, url, secret_header, secret)
-- VALUES ('meeting_tasks', 'https://YOUR-N8N/webhook/bb-meeting-tasks', 'x-webhook-secret', 'YOUR-SECRET')
-- ON CONFLICT (name) DO UPDATE SET url = EXCLUDED.url, secret_header = EXCLUDED.secret_header,
--   secret = EXCLUDED.secret, updated_at = now();
--
-- 3. After uploading a transcript, see what n8n answered (200 = received):
--
-- SELECT created, status_code, left(content::text, 200) AS response, error_msg
-- FROM net._http_response ORDER BY created DESC LIMIT 5;


-- ==================== 2. 20261211_02_cc_task_work_refs.sql ====================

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


-- ==================== 3. 20261211_03_cc_meetings_sent_by_app.sql ====================

-- Meeting transcripts are now sent to n8n by the app's server instead of by the database, so an admin sees n8n's
-- answer straight away (a wrong secret or address shows on the meeting instead of it waiting forever).
-- The address and secret move to Vercel environment variables N8N_MEETING_WEBHOOK_URL and
-- N8N_MEETING_WEBHOOK_SECRET (see docs/MEETING-TRANSCRIPTS.md).
-- Run once in Supabase → SQL Editor, after the app version with this change is live. Safe to run again.

-- Stop the database sending transcripts itself (otherwise each one would be sent twice).
DROP TRIGGER IF EXISTS meeting_webhook ON public.cc_meetings;
DROP FUNCTION IF EXISTS public.send_meeting_webhook();

-- The database no longer needs the meeting webhook's address and secret.
DELETE FROM public.app_webhooks WHERE name = 'meeting_tasks';


-- ==================== 4. 20261211_04_cc_meeting_reply_token.sql ====================

-- n8n hands back a meeting's suggested tasks without the Supabase secret key.
-- When the app sends a transcript it attaches a one-time random reply code (only its SHA-256 hash is stored here).
-- n8n returns that code with the tasks to cc_meeting_reply(), calling with the project's publishable key. The reply is
-- accepted only if the code matches that meeting while it's waiting for suggestions; the code then stops working.
-- Run once in Supabase → SQL Editor. Safe to run again.

ALTER TABLE public.cc_meetings ADD COLUMN IF NOT EXISTS reply_token_hash text;

CREATE OR REPLACE FUNCTION public.cc_meeting_reply(p_meeting text, p_token text, p_tasks jsonb,
                                                   p_summary text DEFAULT NULL, p_error text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  m public.cc_meetings;
  result text;
BEGIN
  SELECT * INTO m FROM public.cc_meetings WHERE id = p_meeting FOR UPDATE;
  IF NOT FOUND OR m.reply_token_hash IS NULL OR coalesce(p_token, '') = ''
     OR m.reply_token_hash <> encode(sha256(convert_to(p_token, 'UTF8')), 'hex') THEN
    RAISE EXCEPTION 'Unknown meeting or reply code.' USING ERRCODE = '42501';
  END IF;
  IF m.status <> 'processing' THEN
    RAISE EXCEPTION 'This meeting isn''t waiting for suggestions any more.';
  END IF;
  result := public.cc_meeting_result(p_meeting, coalesce(p_tasks, '[]'::jsonb), p_summary, p_error);
  UPDATE public.cc_meetings SET reply_token_hash = NULL WHERE id = p_meeting;
  RETURN result;
END $$;

REVOKE ALL ON FUNCTION public.cc_meeting_reply(text, text, jsonb, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cc_meeting_reply(text, text, jsonb, text, text) TO anon, authenticated, service_role;


-- ==================== 5. 20261211_05_cc_meetings_for_team.sql ====================

-- Meetings for team members: anyone on the team list can upload their own meeting transcripts and turn the action
-- items into tasks for themselves only.
--   scope 'team': an admin's meeting; suggestions go to anyone, created by the admin (as before).
--   scope 'self': someone's own meeting; the AI is asked for that person's action items, and tasks can only be
--                 created for them (cc_add_my_meeting_task).
-- Team members see only the meetings they uploaded. Admins still see every meeting.
-- Run once in Supabase → SQL Editor. Safe to run again.

ALTER TABLE public.cc_meetings ADD COLUMN IF NOT EXISTS owner_user uuid DEFAULT auth.uid();
ALTER TABLE public.cc_meetings ADD COLUMN IF NOT EXISTS owner_person uuid REFERENCES public.cc_people(id) ON DELETE SET NULL;
ALTER TABLE public.cc_meetings ADD COLUMN IF NOT EXISTS scope text NOT NULL DEFAULT 'team';
ALTER TABLE public.cc_meetings DROP CONSTRAINT IF EXISTS cc_meetings_scope_check;
ALTER TABLE public.cc_meetings ADD CONSTRAINT cc_meetings_scope_check CHECK (scope IN ('team', 'self'));

-- A team member's own meetings (admins keep cc_meetings_admin, which covers everything).
DROP POLICY IF EXISTS cc_meetings_own ON public.cc_meetings;
CREATE POLICY cc_meetings_own ON public.cc_meetings FOR ALL TO authenticated
  USING (public.cc_my_person() IS NOT NULL AND owner_user = auth.uid())
  WITH CHECK (public.cc_my_person() IS NOT NULL AND owner_user = auth.uid() AND scope = 'self'
              AND owner_person = public.cc_my_person());

-- Create a task for yourself from one of your own meetings.
CREATE OR REPLACE FUNCTION public.cc_add_my_meeting_task(p_meeting text, p_title text, p_description text,
                                                         p_due date, p_priority text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE me uuid := public.cc_my_person(); mt public.cc_meetings; new_id text;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Your sign-in isn''t linked to anyone on the team list. Ask an admin.'; END IF;
  SELECT * INTO mt FROM public.cc_meetings WHERE id = p_meeting;
  IF NOT FOUND OR mt.owner_user IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'You can only create tasks from meetings you uploaded.';
  END IF;
  IF length(trim(coalesce(p_title, ''))) = 0 THEN RAISE EXCEPTION 'Give the task a title'; END IF;
  INSERT INTO public.cc_tasks (title, description, person_id, due, priority, source, meeting_id, created_by, updated_by)
  VALUES (left(trim(p_title), 300), left(coalesce(p_description, ''), 4000), me, p_due,
          CASE WHEN p_priority IN ('critical','high','normal','low') THEN p_priority ELSE 'normal' END,
          'meeting', p_meeting, me, public.cc_by_label())
  RETURNING id INTO new_id;
  INSERT INTO public.cc_activity (task_id, text, by_label)
  VALUES (new_id, 'Created from the meeting "' || left(mt.title, 120) || '"', public.cc_by_label());
  RETURN new_id;
END $$;
REVOKE ALL ON FUNCTION public.cc_add_my_meeting_task(text, text, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cc_add_my_meeting_task(text, text, text, date, text) TO authenticated;


-- ==================== 6. 20261211_06_leave_decline_by_email.sql ====================

-- Leave by email: reviewers can now DECLINE by replying too, not only approve.
-- review_leave_by_email() records "approved" or "declined" exactly like the Approve / Decline buttons in the
-- calendar (the whole request, and the requester gets the in-app notification). It only acts on a request that is
-- still pending and only for a leave reviewer's address (leave_reviewer_emails()). Only n8n (the service role) can
-- call it. approve_leave_by_email() stays for older workflows and now goes through it.
-- Run once in Supabase → SQL Editor. Safe to run again.

CREATE OR REPLACE FUNCTION public.review_leave_by_email(p_event_id text, p_reviewer_email text, p_decision text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  entry public.custom_events;
  reviewer text := lower(trim(coalesce(p_reviewer_email, '')));
  decision text := CASE lower(trim(coalesce(p_decision, '')))
                     WHEN 'approve' THEN 'approved' WHEN 'approved' THEN 'approved'
                     WHEN 'decline' THEN 'declined' WHEN 'declined' THEN 'declined' END;
BEGIN
  IF decision IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid_decision');
  END IF;
  IF NOT (reviewer = ANY (public.leave_reviewer_emails())) THEN
    RETURN jsonb_build_object('status', 'not_a_reviewer');
  END IF;
  SELECT * INTO entry FROM public.custom_events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND OR entry.team_kind IS DISTINCT FROM 'leave' THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;
  IF entry.leave_status IS DISTINCT FROM 'pending' THEN
    -- Already approved or declined (in the calendar or by an earlier email): change nothing.
    RETURN jsonb_build_object('status', 'already_' || coalesce(entry.leave_status, 'reviewed'),
      'person_name', entry.person_name, 'start', entry.date, 'end', coalesce(entry.end_date, entry.date));
  END IF;
  PERFORM set_config('app.team_write', 'allowed', true);
  UPDATE public.custom_events SET leave_status = decision WHERE series_id = entry.series_id;
  IF entry.owner_id IS NOT NULL THEN
    INSERT INTO public.leave_notifications (user_id, event_id, start_date, end_date, status)
    VALUES (entry.owner_id, entry.id, entry.date, coalesce(entry.end_date, entry.date), decision);
  END IF;
  RETURN jsonb_build_object('status', decision, 'person_name', entry.person_name,
    'start', entry.date, 'end', coalesce(entry.end_date, entry.date), 'decided_by', reviewer);
END $$;

CREATE OR REPLACE FUNCTION public.approve_leave_by_email(p_event_id text, p_reviewer_email text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT public.review_leave_by_email(p_event_id, p_reviewer_email, 'approved')
$$;

REVOKE ALL ON FUNCTION public.review_leave_by_email(text, text, text), public.approve_leave_by_email(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_leave_by_email(text, text, text), public.approve_leave_by_email(text, text)
  TO service_role;


-- ==================== 7. 20261211_07_leave_tracker.sql ====================

-- Leave tracker and conference blackout.
--   * Allowance per leave year (1 July to 30 June): the first 5 working days of leave are unpaid; any more leave in
--     that year is paid. Working days are Monday to Friday. Approved leave counts; pending leave is shown apart.
--   * Leave can't be booked from 7 days before a conference until the conference ends (Conference In-Person,
--     international conferences and Balesin trips). Admins can still add it.
-- Run once in Supabase → SQL Editor. Safe to run again.

-- The leave year a date falls in: 1 July to 30 June.
CREATE OR REPLACE FUNCTION public.leave_year_start(p_on date) RETURNS date
LANGUAGE sql IMMUTABLE AS $$
  SELECT make_date(CASE WHEN extract(month FROM p_on) >= 7 THEN extract(year FROM p_on)::int ELSE extract(year FROM p_on)::int - 1 END, 7, 1)
$$;

-- Monday-to-Friday days from p_start to p_end (inclusive), only those inside [p_from, p_to].
CREATE OR REPLACE FUNCTION public.leave_working_days(p_start date, p_end date, p_from date DEFAULT '-infinity', p_to date DEFAULT 'infinity')
RETURNS integer LANGUAGE sql IMMUTABLE AS $$
  SELECT count(*)::int FROM generate_series(greatest(p_start, p_from), least(coalesce(p_end, p_start), p_to), interval '1 day') d
  WHERE extract(isodow FROM d) < 6
$$;

-- Conferences that a leave from p_start to p_end would overlap, counting the 7 days before each one.
CREATE OR REPLACE FUNCTION public.leave_conference_clash(p_start date, p_end date)
RETURNS TABLE (title text, start_date date, end_date date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT e.title, e.date, coalesce(e.end_date, e.date)
  FROM public.custom_events e
  WHERE e.team_kind IS NULL
    AND (e.title ILIKE '%conference%' OR e.category = 'conference')
    AND NOT EXISTS (SELECT 1 FROM public.event_deletions x WHERE x.key = e.id)
    AND p_start <= coalesce(e.end_date, e.date)
    AND p_end >= e.date - 7
  ORDER BY e.date
$$;

-- Leave tracker rows: everyone for admins and leave reviewers, otherwise just your own.
CREATE OR REPLACE FUNCTION public.leave_tracker(p_on date DEFAULT current_date)
RETURNS TABLE (owner_id uuid, person_name text, year_start date, year_end date, approved_days integer,
               pending_days integer, unpaid_used integer, unpaid_left integer, paid_days integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH yr AS (SELECT public.leave_year_start(p_on) AS ys, (public.leave_year_start(p_on) + interval '1 year' - interval '1 day')::date AS ye),
  rows AS (
    SELECT e.owner_id, max(e.person_name) AS person_name,
      sum(CASE WHEN e.leave_status = 'approved' THEN public.leave_working_days(e.date, e.end_date, yr.ys, yr.ye) ELSE 0 END)::int AS approved_days,
      sum(CASE WHEN e.leave_status = 'pending' THEN public.leave_working_days(e.date, e.end_date, yr.ys, yr.ye) ELSE 0 END)::int AS pending_days
    FROM public.custom_events e, yr
    WHERE e.team_kind = 'leave' AND e.owner_id IS NOT NULL AND e.id = e.series_id
      AND e.date <= yr.ye AND coalesce(e.end_date, e.date) >= yr.ys
      AND (public.can_review_leave() OR public.can_edit_events(auth.uid()) OR e.owner_id = auth.uid())
    GROUP BY e.owner_id
  )
  SELECT r.owner_id, r.person_name, yr.ys, yr.ye, r.approved_days, r.pending_days,
         least(5, r.approved_days), greatest(0, 5 - r.approved_days), greatest(0, r.approved_days - 5)
  FROM rows r, yr
  ORDER BY r.person_name
$$;

-- What a leave request would mean: working days, how many unpaid / paid, and any conference clash.
-- Other leave in the same leave year (approved and pending, except p_exclude) uses the unpaid days first.
CREATE OR REPLACE FUNCTION public.leave_preview(p_owner uuid, p_start date, p_end date, p_exclude text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  who uuid := coalesce(p_owner, auth.uid());
  skip text := (SELECT series_id FROM public.custom_events WHERE id = p_exclude);
  ys date; ye date; days int; before int;
  total int := 0; unpaid int := 0; left_after int := NULL;
BEGIN
  IF p_start IS NULL OR p_end IS NULL OR p_end < p_start OR p_end > p_start + 365 THEN RETURN NULL; END IF;
  IF who IS DISTINCT FROM auth.uid() AND NOT (public.can_review_leave() OR public.can_edit_events(auth.uid())) THEN
    RAISE EXCEPTION 'You can only see your own leave';
  END IF;
  -- Each leave year the request touches (a leave across 30 June / 1 July counts in both, separately).
  ys := public.leave_year_start(p_start);
  WHILE ys <= p_end LOOP
    ye := (ys + interval '1 year' - interval '1 day')::date;
    days := public.leave_working_days(p_start, p_end, ys, ye);
    SELECT coalesce(sum(public.leave_working_days(e.date, e.end_date, ys, ye)), 0)::int INTO before
    FROM public.custom_events e
    WHERE e.team_kind = 'leave' AND e.owner_id = who AND e.id = e.series_id
      AND e.leave_status IN ('approved', 'pending') AND e.series_id IS DISTINCT FROM skip
      AND e.date <= ye AND coalesce(e.end_date, e.date) >= ys;
    unpaid := unpaid + least(days, greatest(0, 5 - before));
    total := total + days;
    IF left_after IS NULL THEN left_after := greatest(0, 5 - before - days); END IF;
    ys := (ys + interval '1 year')::date;
  END LOOP;
  RETURN jsonb_build_object(
    'days', total, 'unpaid', unpaid, 'paid', total - unpaid,
    'unpaid_left_after', left_after, 'year_start', public.leave_year_start(p_start),
    'conferences', coalesce((SELECT jsonb_agg(jsonb_build_object('title', c.title, 'start', c.start_date, 'end', c.end_date))
                             FROM public.leave_conference_clash(p_start, p_end) c), '[]'::jsonb),
    'blocked', EXISTS (SELECT 1 FROM public.leave_conference_clash(p_start, p_end)) AND NOT public.can_edit_events(auth.uid()));
END $$;

REVOKE ALL ON FUNCTION public.leave_conference_clash(date, date), public.leave_tracker(date), public.leave_preview(uuid, date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_conference_clash(date, date), public.leave_tracker(date), public.leave_preview(uuid, date, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.leave_year_start(date), public.leave_working_days(date, date, date, date) TO authenticated;

-- Saving leave: the conference blackout is checked here too, so it can't be skipped.
CREATE OR REPLACE FUNCTION public.save_team_entry(p_id text, p_kind text, p_name text, p_start date, p_end date, p_note text, p_location text, p_owner uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE existing public.custom_events; entry_id text; entry_owner uuid; sid text; version integer; next_status text; admin_access boolean; clash text;
BEGIN
 p_id:=NULLIF(p_id,''); IF NOT (public.is_team_member() OR public.can_edit_events(auth.uid())) THEN RAISE EXCEPTION 'Team access required'; END IF;
 admin_access:=public.can_edit_events(auth.uid());
 IF p_kind IS NULL OR p_name IS NULL OR p_start IS NULL OR p_end IS NULL OR p_note IS NULL OR p_location IS NULL OR p_kind NOT IN ('birthday','leave','travel') OR length(trim(p_name)) NOT BETWEEN 1 AND 150 OR length(p_note)>1000 OR length(p_location)>250 OR p_end<p_start OR p_end>p_start+365 THEN RAISE EXCEPTION 'Invalid team entry'; END IF;
 -- Leave can't be booked from 7 days before a conference until it ends (admins can still add it).
 IF p_kind='leave' AND NOT admin_access THEN
   SELECT string_agg(c.title || ' (' || to_char(c.start_date,'FMDD Mon') || CASE WHEN c.end_date<>c.start_date THEN ' to ' || to_char(c.end_date,'FMDD Mon YYYY') ELSE to_char(c.start_date,' YYYY') END || ')', '; ')
     INTO clash FROM public.leave_conference_clash(p_start, p_end) c;
   IF clash IS NOT NULL THEN
     RAISE EXCEPTION 'Leave can''t be booked from a week before a conference until it ends: %. Please choose other dates, or ask an admin.', clash;
   END IF;
 END IF;
 IF p_id IS NOT NULL THEN SELECT * INTO existing FROM public.custom_events WHERE id=p_id FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Entry not found'; END IF; END IF;
 IF p_id IS NOT NULL AND existing.team_kind IS NULL THEN RAISE EXCEPTION 'Not a team entry'; END IF;
 IF NOT admin_access AND (p_kind='birthday' OR (p_id IS NOT NULL AND (existing.owner_id IS DISTINCT FROM auth.uid() OR existing.team_kind='birthday'))) THEN RAISE EXCEPTION 'You can only change your own leave and travel'; END IF;
 IF p_owner IS NOT NULL AND NOT admin_access AND p_owner<>auth.uid() THEN RAISE EXCEPTION 'Cannot assign another owner'; END IF;
 entry_owner:=CASE WHEN admin_access THEN COALESCE(p_owner,existing.owner_id,auth.uid()) ELSE auth.uid() END;
 entry_id:=COALESCE(p_id,'custom-'||gen_random_uuid()::text); sid:=COALESCE(existing.series_id,entry_id); version:=COALESCE(existing.revision,0)+1; next_status:=CASE WHEN p_kind='leave' THEN 'pending' ELSE NULL END;
 PERFORM set_config('app.team_write','allowed',true);
 DELETE FROM public.custom_events WHERE series_id=sid AND id<>entry_id;
 INSERT INTO public.custom_events(id,series_id,title,date,end_date,time,location,category,description,created_by,show_in,team_kind,owner_id,person_name,leave_status,revision,short)
 VALUES(entry_id,sid,p_name,p_start,p_end,'All day',p_location,CASE p_kind WHEN 'birthday' THEN 'teambirthday' WHEN 'leave' THEN 'teamonleave' ELSE CASE lower(split_part(trim(p_name), ' ', 1)) WHEN 'dale' THEN 'daletravel' WHEN 'dean' THEN 'deantravel' ELSE 'teamtravel' END END,p_note,auth.uid(),ARRAY[]::text[],p_kind,entry_owner,p_name,next_status,version,upper(p_name))
 ON CONFLICT(id) DO UPDATE SET title=excluded.title,date=excluded.date,end_date=excluded.end_date,time=excluded.time,location=excluded.location,category=excluded.category,description=excluded.description,team_kind=excluded.team_kind,owner_id=excluded.owner_id,person_name=excluded.person_name,leave_status=excluded.leave_status,revision=excluded.revision,short=excluded.short;
 RETURN jsonb_build_object('id',entry_id,'revision',version,'status',next_status);
END $function$;


-- ==================== 8. 20261211_08_leave_admin.sql ====================

-- Leave in the Command Centre admin panel (Team › Leave).
--   * leave_admin_access(): Command Centre admins, calendar editors and the leave reviewers.
--   * leave_tracker: those people see everyone (team members still see only themselves).
--   * leave_requests(p_on): every leave request in the leave year containing p_on (1 July – 30 June), including
--     declined ones, with working days and how many of them are unpaid / paid. The first 5 working days of
--     approved leave in the year (in date order) are unpaid, the rest paid; a pending request is shown as if it
--     were approved next.
-- Run once in Supabase → SQL Editor, after 20261211_07_leave_tracker.sql. Safe to run again.

CREATE OR REPLACE FUNCTION public.leave_admin_access() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.can_review_leave() OR public.can_edit_events(auth.uid()) OR coalesce(public.cc_is_admin(), false)
$$;

CREATE OR REPLACE FUNCTION public.leave_tracker(p_on date DEFAULT current_date)
RETURNS TABLE (owner_id uuid, person_name text, year_start date, year_end date, approved_days integer,
               pending_days integer, unpaid_used integer, unpaid_left integer, paid_days integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH yr AS (SELECT public.leave_year_start(p_on) AS ys, (public.leave_year_start(p_on) + interval '1 year' - interval '1 day')::date AS ye),
  rows AS (
    -- One row per person: by their sign-in, or by name for leave an admin entered without one.
    SELECT (array_agg(e.owner_id) FILTER (WHERE e.owner_id IS NOT NULL))[1] AS owner_id, max(e.person_name) AS person_name,
      sum(CASE WHEN e.leave_status = 'approved' THEN public.leave_working_days(e.date, e.end_date, yr.ys, yr.ye) ELSE 0 END)::int AS approved_days,
      sum(CASE WHEN e.leave_status = 'pending' THEN public.leave_working_days(e.date, e.end_date, yr.ys, yr.ye) ELSE 0 END)::int AS pending_days
    FROM public.custom_events e, yr
    WHERE e.team_kind = 'leave' AND e.id = e.series_id
      AND e.date <= yr.ye AND coalesce(e.end_date, e.date) >= yr.ys
      AND (public.leave_admin_access() OR e.owner_id = auth.uid())
    GROUP BY coalesce(e.owner_id::text, lower(trim(e.person_name)))
  )
  SELECT r.owner_id, r.person_name, yr.ys, yr.ye, r.approved_days, r.pending_days,
         least(5, r.approved_days), greatest(0, 5 - r.approved_days), greatest(0, r.approved_days - 5)
  FROM rows r, yr
  ORDER BY r.person_name
$$;

CREATE OR REPLACE FUNCTION public.leave_requests(p_on date DEFAULT current_date)
RETURNS TABLE (id text, owner_id uuid, person_name text, start_date date, end_date date, status text, note text,
               revision integer, working_days integer, unpaid integer, paid integer, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH yr AS (SELECT public.leave_year_start(p_on) AS ys, (public.leave_year_start(p_on) + interval '1 year' - interval '1 day')::date AS ye),
  base AS (
    SELECT e.id, e.owner_id, e.person_name, e.date, coalesce(e.end_date, e.date) AS end_date, e.leave_status,
           e.description, e.revision, e.created_at,
           public.leave_working_days(e.date, e.end_date, yr.ys, yr.ye) AS days
    FROM public.custom_events e, yr
    WHERE public.leave_admin_access()
      AND e.team_kind = 'leave' AND e.id = e.series_id
      AND e.date <= yr.ye AND coalesce(e.end_date, e.date) >= yr.ys
  ),
  counted AS (
    SELECT b.*,
      -- Unpaid days go to approved leave first, in date order (as the tracker counts). A pending request is
      -- shown as if approved next: after all of the person's approved leave and their earlier pending requests.
      CASE WHEN b.leave_status = 'pending'
        THEN coalesce(sum(CASE WHEN b.leave_status = 'approved' THEN b.days ELSE 0 END)
               OVER (PARTITION BY coalesce(b.owner_id::text, lower(trim(b.person_name)))), 0)
           + coalesce(sum(CASE WHEN b.leave_status = 'pending' THEN b.days ELSE 0 END)
               OVER (PARTITION BY coalesce(b.owner_id::text, lower(trim(b.person_name))) ORDER BY b.date, b.created_at
                     ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)
        ELSE coalesce(sum(CASE WHEN b.leave_status = 'approved' THEN b.days ELSE 0 END)
               OVER (PARTITION BY coalesce(b.owner_id::text, lower(trim(b.person_name))) ORDER BY b.date, b.created_at
                     ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)
      END::int AS before
    FROM base b
  )
  SELECT c.id, c.owner_id, c.person_name, c.date, c.end_date, coalesce(c.leave_status, 'pending'), coalesce(c.description, ''),
         c.revision, c.days,
         CASE WHEN c.leave_status = 'declined' THEN 0 ELSE least(c.days, greatest(0, 5 - c.before)) END,
         CASE WHEN c.leave_status = 'declined' THEN 0 ELSE c.days - least(c.days, greatest(0, 5 - c.before)) END,
         c.created_at
  FROM counted c
  ORDER BY c.date DESC, c.person_name
$$;

REVOKE ALL ON FUNCTION public.leave_admin_access(), public.leave_tracker(date), public.leave_requests(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_admin_access(), public.leave_tracker(date), public.leave_requests(date) TO authenticated;


-- ==================== 9. 20261211_job_descriptions_update.sql ====================

-- Roles and step owners updated to the new job descriptions (compiled JDs, v1.0 draft, 4 Dec 2026).
--   A. Three roles renamed to their job titles (role ids unchanged, so step owners stay linked).
--   B. Everyone's job title in the app set to their job description title (location kept).
--   C. Owners for the steps that had none: NZ Sales Tour (5) and Balesin / International Conference (18 each).
--   D. Five Facebook-group steps move to Member Communications; four registration-form steps move to
--      Development & Automation.
-- Applies to events approved from now on; tasks already created keep their owners.
-- Run once in Supabase → SQL Editor, after the workflow seeds. Safe to run again.


-- A. Role titles
UPDATE public.cc_roles SET title = 'Development & Automation Specialist' WHERE id = 'special-projects';
UPDATE public.cc_roles SET title = 'Web & Infrastructure Developer' WHERE id = 'tech-infrastructure';
UPDATE public.cc_roles SET title = 'Multimedia Coordinator & Photographer' WHERE id = 'content-coordinator';

-- B. Job titles (keeps the location in brackets, e.g. "(Dumaguete)")
UPDATE public.cc_people p
SET role_title = v.title || coalesce(' (' || substring(p.role_title FROM '\(([^()]*)\)\s*$') || ')', '')
FROM (VALUES
  ('Albert Adalid', 'Graphic Designer'),
  ('Ali Cabalhin', 'Accounts & Operations Support Officer'),
  ('Belle Dagooc', 'Management Assistant'),
  ('Finn Beaumont', 'Studio & Events Coordinator'),
  ('Florence Nonato', '1Brain Support & Systems Champion'),
  ('Irvin Garcia', 'Web & Infrastructure Developer'),
  ('Jeffrey Alipio', 'Video Editor'),
  ('Jerson Putis Jr.', 'Development & Automation Specialist'),
  ('Joshua Taylor', 'General Manager'),
  ('Joy Torres', 'Executive Assistant to the General Manager'),
  ('Kevin Chris Durango', 'CRM & Automations Champion'),
  ('Luke Taylor', 'Business Blueprint Consultant'),
  ('Rodney Owen', 'Business Blueprint Consultant'),
  ('Lyn Ybanez', 'Member Communications Officer'),
  ('Monica Villarias', 'Team Leader & Project Manager'),
  ('Ryly Pontino', 'Multimedia Coordinator & Photographer'),
  ('Trisha Sia', 'Member Concierge'),
  ('Wayne Maxilom', 'Outbound Connections & Support Officer')
) AS v(name, title)
WHERE p.name = v.name;

-- C + D. Step owners (only for steps that exist in the workflows on this project)
WITH wanted(workflow, step_id, role_id) AS (VALUES
  -- NZ Sales Tour
  ('nztour', 'NZT07', 'tech-infrastructure'),   -- Campaign setup
  ('nztour', 'NZT11', 'tech-infrastructure'),   -- Landing page live, notify BBNZ
  ('nztour', 'NZT14', 'crm-automations'),       -- Load promo emails in Ontraport
  ('nztour', 'NZTP4', 'crm-automations'),       -- Attendee gift automation
  ('nztour', 'NZTP5', 'crm-automations'),       -- Thank-you emails & tags
  -- Balesin and International Conference: traveller admin (Management Assistant)
  ('balesin', 'BAL01', 'management-assistant'), ('intlconf', 'BAL01', 'management-assistant'),
  ('balesin', 'BAL02', 'management-assistant'), ('intlconf', 'BAL02', 'management-assistant'),
  ('balesin', 'BAL03', 'management-assistant'), ('intlconf', 'BAL03', 'management-assistant'),
  ('balesin', 'BAL04', 'management-assistant'), ('intlconf', 'BAL04', 'management-assistant'),
  ('balesin', 'BAL05', 'management-assistant'), ('intlconf', 'BAL05', 'management-assistant'),
  ('balesin', 'BAL16', 'management-assistant'), ('intlconf', 'BAL16', 'management-assistant'),
  ('balesin', 'BAL17', 'management-assistant'), ('intlconf', 'BAL17', 'management-assistant'),
  ('balesin', 'BAL18', 'management-assistant'), ('intlconf', 'BAL18', 'management-assistant'),
  ('balesin', 'BAL23', 'management-assistant'), ('intlconf', 'BAL23', 'management-assistant'),
  ('balesin', 'BAL28', 'management-assistant'), ('intlconf', 'BAL28', 'management-assistant'),
  -- Balesin and International Conference: trip logistics (Team Leader)
  ('balesin', 'BAL19', 'team-leader'), ('intlconf', 'BAL19', 'team-leader'),
  ('balesin', 'BAL20', 'team-leader'), ('intlconf', 'BAL20', 'team-leader'),
  ('balesin', 'BAL21', 'team-leader'), ('intlconf', 'BAL21', 'team-leader'),
  ('balesin', 'BAL22', 'team-leader'), ('intlconf', 'BAL22', 'team-leader'),
  ('balesin', 'BAL25', 'team-leader'), ('intlconf', 'BAL25', 'team-leader'),
  ('balesin', 'BAL26', 'team-leader'), ('intlconf', 'BAL26', 'team-leader'),
  ('balesin', 'BAL27', 'team-leader'), ('intlconf', 'BAL27', 'team-leader'),
  ('balesin', 'BAL29', 'team-leader'), ('intlconf', 'BAL29', 'team-leader'),
  -- Members Facebook group → Member Communications Officer
  ('dd', 'DD15', 'member-comms'), ('ortd', 'OR15', 'member-comms'), ('wbs', 'WB15', 'member-comms'),
  ('wle', 'WL16', 'member-comms'), ('wle', 'WL08', 'member-comms'),
  -- Registration forms → Development & Automation Specialist
  ('dd', 'DD03', 'special-projects'), ('ortd', 'OR03', 'special-projects'), ('wbs', 'WB03', 'special-projects'),
  ('masters', 'MR04', 'special-projects')
),
steps AS (
  SELECT w.key AS workflow, st->>'id' AS step_id
  FROM public.cc_settings c, jsonb_each(c.value->'WF') w,
       jsonb_array_elements(w.value->'stages') sg, jsonb_array_elements(sg->'steps') st
  WHERE c.key = 'eventref'
)
INSERT INTO public.cc_step_roles (workflow, step_id, role_id)
SELECT x.workflow, x.step_id, x.role_id
FROM wanted x
JOIN steps s USING (workflow, step_id)
WHERE EXISTS (SELECT 1 FROM public.cc_roles r WHERE r.id = x.role_id)
ON CONFLICT (workflow, step_id) DO UPDATE SET role_id = EXCLUDED.role_id;



-- ==================== 10. 20261211_a_team_workflow.sql ====================

-- A-Team workflow, from the A-Team Process Workflow SOP (Business Blueprint standard operating procedure).
-- AUS and NZ A-Team meetings (event type "A-Teams") get one project per month:
--   once a month : update the A-Team website/registration page and the email banners
--   each session : Ontraport event, reminders (3-day email, 24-hour email, 2-hour SMS), capacity monitoring,
--                  the session itself (consultant, member support, tech support) and the follow-up afterwards
-- Once a year / once a season, as repeating tasks (Command Centre › Repeating tasks):
--   annual planning (start of the year), Zoom rooms for the year (1 week before the first session),
--   seasonal email banner & graphics (1 week before Summer, Autumn, Winter and Spring).
-- Owners follow the SOP and the job descriptions: OP Master = CRM & Automations Champion, Zoom Master = Outbound
-- Connections & Support Officer, Member Support Team = Member Concierge, consultant = Business Blueprint Consultant.
-- Run once in Supabase → SQL Editor, after the job descriptions update. Safe to run again (the workflow is only
-- added if it isn't there, so later edits are kept).


UPDATE public.cc_settings
SET value = jsonb_set(value, '{WF,ateam}', $wf${
 "label": "A-Team (monthly)",
 "type": "ateam",
 "monthly": true,
 "notes": [
  "From the A-Team Process Workflow SOP. One project per month for the A-Team sessions (AUS and NZ).",
  "Annual planning, the yearly Zoom rooms and the seasonal banners are repeating tasks, not part of each month.",
  "Focus groups hold at most 10 members: close a session time on bburl.co/accountability once it's full."
 ],
 "stages": [
  {
   "name": "Month set-up",
   "scope": "month",
   "steps": [
    {"id": "AT01", "t": "Update the A-Team website and registration page for this month's sessions",
     "desc": "Current season and session details, dates and times.",
     "txt": "3 weeks before", "owner": "OP Master", "when": {"k": "first", "d": 21},
     "src": "A-Team Process Workflow · 4A Event setup"},
    {"id": "AT02", "t": "Update the A-Team email banners with the season's approved design",
     "desc": "Use the seasonal designs from the Graphic Designer.",
     "txt": "2 weeks before", "owner": "OP Master", "when": {"k": "first", "d": 14},
     "src": "A-Team Process Workflow · 4B Email & SMS reminder automation"}
   ]
  },
  {
   "name": "Before each session",
   "scope": "session",
   "steps": [
    {"id": "AT03", "t": "Set up the A-Team event in Ontraport",
     "desc": "Date, time and Zoom link; connect the right member registration form and event group.",
     "txt": "3 weeks before", "owner": "OP Master", "when": {"k": "before", "d": 21},
     "src": "A-Team Process Workflow · 4A Event setup"},
    {"id": "AT04", "t": "Schedule and test the reminders: 3-day email, 24-hour email, 2-hour SMS",
     "desc": "Check every reminder has the right session details and Zoom link, then test that members get them at the right times.",
     "txt": "1 week before", "owner": "OP Master", "when": {"k": "before", "d": 7}, "after": ["AT03"],
     "src": "A-Team Process Workflow · 4B Email & SMS reminder automation"},
    {"id": "AT05", "t": "Monitor focus-group registrations daily (max 10 per group)",
     "desc": "Check numbers every day until the session. When a group reaches 10, close that session time on bburl.co/accountability and point extra registrations to other times or groups.",
     "txt": "daily until the session", "owner": "OP Master", "when": {"k": "before", "d": 1}, "after": ["AT03"],
     "src": "A-Team Process Workflow · 4C Focus group capacity monitoring"}
   ]
  },
  {
   "name": "Session day",
   "scope": "session",
   "steps": [
    {"id": "AT06", "t": "Facilitate the session: open Zoom 10 minutes early, members share wins, challenges and focus",
     "desc": "Welcome members as they join and start on time. Guide the discussion with support and accountability.",
     "txt": "on the day", "owner": "Consultant", "when": {"k": "day"},
     "src": "A-Team Process Workflow · 5 A-Team session delivery"},
    {"id": "AT07", "t": "Session support: links, notes, action items and members who need help",
     "desc": "Prepare links, note resources and action items shared, and watch for members who need extra help. Book a separate support call when there isn't time in the session.",
     "txt": "on the day", "owner": "Member Support Team", "when": {"k": "day"},
     "src": "A-Team Process Workflow · 6 Member Support Team responsibilities"},
    {"id": "AT08", "t": "Technical support during the session",
     "desc": "Help the consultant with anything technical in the meeting.",
     "txt": "on the day", "owner": "Development & Automation Specialist", "when": {"k": "day"},
     "src": "A-Team Process Workflow · 6 Session support; job description (A-Team support)"}
   ]
  },
  {
   "name": "After the session",
   "scope": "session",
   "steps": [
    {"id": "AT09", "t": "Save the recording and session notes; update member records in Ontraport",
     "desc": "Review the notes and action items, and record them against the right members.",
     "txt": "1 day after", "owner": "Member Support Team", "when": {"k": "after", "d": 1}, "after": ["AT07"],
     "src": "A-Team Process Workflow · 6 Member records; 7 Post-session follow-up"},
    {"id": "AT10", "t": "Follow up support requests, book support calls, escalate anything unresolved",
     "desc": "Book the extra support calls identified in the session and pass unresolved concerns to the right team member.",
     "txt": "1 day after", "owner": "Member Support Team", "when": {"k": "after", "d": 1}, "after": ["AT07"],
     "src": "A-Team Process Workflow · 7 Post-session follow-up"},
    {"id": "AT11", "t": "Contact members who missed their session",
     "desc": "Check registrations against check-ins, then call the members who registered but didn't attend.",
     "txt": "1 day after", "owner": "Member Support Team", "when": {"k": "after", "d": 1},
     "src": "A-Team Process Workflow · 7 Post-session follow-up"}
   ]
  }
 ]
}$wf$::jsonb)
-- Only when the A-Team workflow isn't there yet: running this again never undoes edits made in the workflow editor.
WHERE key = 'eventref' AND NOT (value->'WF' ? 'ateam');

-- The "A-Teams" event type now uses this workflow.
UPDATE public.cc_settings
SET value = jsonb_set(value, '{ETYPES}', (
  SELECT jsonb_agg(CASE WHEN e->>'id' = 'ateam'
                        THEN e || '{"wf": "ateam", "info": "A-Team Process Workflow SOP: month set-up, before / on / after each session"}'::jsonb
                        ELSE e END ORDER BY ord)
  FROM jsonb_array_elements(value->'ETYPES') WITH ORDINALITY AS t(e, ord)))
WHERE key = 'eventref';

-- Who does each step (change any time in Events & workflows › Workflows).
INSERT INTO public.cc_step_roles (workflow, step_id, role_id)
SELECT * FROM (VALUES
  ('ateam', 'AT01', 'crm-automations'),
  ('ateam', 'AT02', 'crm-automations'),
  ('ateam', 'AT03', 'crm-automations'),
  ('ateam', 'AT04', 'crm-automations'),
  ('ateam', 'AT05', 'crm-automations'),
  ('ateam', 'AT06', 'consultant'),
  ('ateam', 'AT07', 'member-concierge'),
  ('ateam', 'AT08', 'special-projects'),
  ('ateam', 'AT09', 'member-concierge'),
  ('ateam', 'AT10', 'member-concierge'),
  ('ateam', 'AT11', 'member-concierge')
) AS v(workflow, step_id, role_id)
WHERE EXISTS (SELECT 1 FROM public.cc_roles r WHERE r.id = v.role_id)
ON CONFLICT (workflow, step_id) DO NOTHING;

-- Once a year / once a season (Repeating tasks). Each is due lead_days before its date.
INSERT INTO public.cc_recurring (id, title, description, role_id, priority, cadence, anchor, lead_days, created_by)
SELECT * FROM (VALUES
  ('ateam-annual-planning', 'A-Team annual planning: confirm this year''s schedule',
   'At the first Member Success meeting of the year: review last year''s A-Team schedule, decide whether it changes, and communicate the confirmed schedule to the teams. (A-Team Process Workflow · 1)',
   'consultant', 'normal', 'annual', DATE '2027-01-06', 0, 'A-Team SOP'),
  ('ateam-zoom-rooms', 'A-Team Zoom rooms for the year',
   'Create and configure the year''s A-Team Zoom rooms; confirm meeting IDs, passcodes and access settings; share the details with the OP Master and the Member Support Team. (A-Team Process Workflow · 2)',
   'outbound-support', 'high', 'annual', DATE '2027-01-04', 7, 'A-Team SOP'),
  ('ateam-banner-autumn', 'A-Team email banner & graphics: Autumn (March–May)',
   'Seasonal design concept, email banners and supporting graphics; give the approved assets to the OP Master. (A-Team Process Workflow · 3)',
   'graphic-designer', 'normal', 'annual', DATE '2027-03-01', 7, 'A-Team SOP'),
  ('ateam-banner-winter', 'A-Team email banner & graphics: Winter (June–August)',
   'Seasonal design concept, email banners and supporting graphics; give the approved assets to the OP Master. (A-Team Process Workflow · 3)',
   'graphic-designer', 'normal', 'annual', DATE '2027-06-01', 7, 'A-Team SOP'),
  ('ateam-banner-spring', 'A-Team email banner & graphics: Spring (September–November)',
   'Seasonal design concept, email banners and supporting graphics; give the approved assets to the OP Master. (A-Team Process Workflow · 3)',
   'graphic-designer', 'normal', 'annual', DATE '2027-09-01', 7, 'A-Team SOP'),
  ('ateam-banner-summer', 'A-Team email banner & graphics: Summer (December–February)',
   'Seasonal design concept, email banners and supporting graphics; give the approved assets to the OP Master. (A-Team Process Workflow · 3)',
   'graphic-designer', 'normal', 'annual', DATE '2027-12-01', 7, 'A-Team SOP')
) AS v(id, title, description, role_id, priority, cadence, anchor, lead_days, created_by)
WHERE EXISTS (SELECT 1 FROM public.cc_roles r WHERE r.id = v.role_id)
ON CONFLICT (id) DO NOTHING;


-- Check: expect 11 steps, all with a role, and 6 repeating tasks
SELECT (SELECT count(*) FROM public.cc_settings, jsonb_array_elements(value->'WF'->'ateam'->'stages') s,
          jsonb_array_elements(s->'steps') WHERE key = 'eventref') AS steps,
       (SELECT count(*) FROM public.cc_step_roles WHERE workflow = 'ateam') AS steps_with_a_role,
       (SELECT count(*) FROM public.cc_recurring WHERE id LIKE 'ateam-%') AS repeating_tasks;


-- ==================== 11. 20261211_workflows_over_sheet_office_closure.sql ====================

-- 1. Workflows win over the old sheet reference: the "⚠ Sheet R51 says 60 days out" style notes that compared
--    each workflow step with the events sheet are removed from the workflows, and from the open tasks already
--    created from them. The workflows (as edited in Events & workflows › Workflows) are the source of truth.
-- 2. Office closed over Christmas: 22 December 2026 to 4 January 2027 (shown like the 2027 closure, a dark grey
--    half day on the Master and Team calendars). No workflow task is due, or starts, while the office is closed:
--    the app moves it to the last working day before the closure.
-- Run once in Supabase → SQL Editor. Safe to run again.


-- 1a. Strip the sheet notes ("flag") from every workflow step.
UPDATE public.cc_settings c
SET value = jsonb_set(c.value, '{WF}', (
  SELECT jsonb_object_agg(w.key,
           jsonb_set(w.value, '{stages}', (
             SELECT coalesce(jsonb_agg(
                      jsonb_set(sg, '{steps}', (SELECT coalesce(jsonb_agg(st - 'flag'), '[]'::jsonb)
                                                FROM jsonb_array_elements(sg->'steps') st))), '[]'::jsonb)
             FROM jsonb_array_elements(w.value->'stages') sg)) - 'sheetOnly')
  FROM jsonb_each(c.value->'WF') w))
WHERE c.key = 'eventref';

-- 1b. And from tasks already created from the workflows.
UPDATE public.cc_tasks SET source_flag = NULL WHERE source_flag IS NOT NULL;

-- 2. Office closure, 22 Dec 2026 – 4 Jan 2027.
SELECT set_config('app.team_write', 'allowed', true);
INSERT INTO public.custom_events (id, series_id, title, date, end_date, time, location, category, description,
                                  show_in, team_kind, person_name, short, revision)
VALUES ('office-closed-2026-12', 'office-closed-2026-12', 'Office closed', '2026-12-22', '2027-01-04', 'All days', '',
        'teamaway', 'Office closed over Christmas and New Year.', ARRAY[]::text[], 'travel', 'Office closed',
        'OFFICE CLOSED', 1)
ON CONFLICT (id) DO UPDATE SET date = EXCLUDED.date, end_date = EXCLUDED.end_date, title = EXCLUDED.title,
  description = EXCLUDED.description;


-- Check: expect 0 steps with a sheet note, 0 tasks with one, and the closure
SELECT (SELECT count(*) FROM public.cc_settings c, jsonb_each(c.value->'WF') w, jsonb_array_elements(w.value->'stages') sg,
          jsonb_array_elements(sg->'steps') st WHERE c.key = 'eventref' AND st ? 'flag') AS steps_with_sheet_notes,
       (SELECT count(*) FROM public.cc_tasks WHERE source_flag IS NOT NULL) AS tasks_with_sheet_notes,
       (SELECT date || ' to ' || end_date FROM public.custom_events WHERE id = 'office-closed-2026-12') AS office_closed;


-- ==================== 12. 20261211_09_no_tasks_while_office_closed.sql ====================

-- No tasks while the office is closed: existing tasks too, and repeating tasks from now on.
--   * cc_office_working_day(d): d, or the last working day (Mon–Fri) before the office closure / weekend it falls in.
--     Office closures are the calendar's "Office closed" entries (category teamaway), e.g. 22 Dec 2026 – 4 Jan 2027.
--   * Open tasks due (or starting) while the office is closed move to the last working day before the closure, with
--     a note in each task's activity. Steps on an event's own day stay (the event is that day); the check at the end
--     lists any, so they can be looked at.
--   * Repeating tasks from now on: due on a working day before a closure; daily ones skip closed days altogether
--     (cc_generate_recurring).
-- Run once in Supabase → SQL Editor, after 20261211_workflows_over_sheet_office_closure.sql. Safe to run again.

CREATE OR REPLACE FUNCTION public.cc_office_working_day(p_date date) RETURNS date
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE d date := p_date; closure_start date;
BEGIN
  IF d IS NULL THEN RETURN NULL; END IF;
  FOR i IN 1..60 LOOP
    SELECT min(e.date) INTO closure_start FROM public.custom_events e
    WHERE e.category = 'teamaway' AND d BETWEEN e.date AND coalesce(e.end_date, e.date);
    IF closure_start IS NOT NULL THEN d := closure_start - 1;
    ELSIF extract(isodow FROM d) >= 6 THEN d := d - (extract(isodow FROM d)::int - 5);
    ELSE RETURN d;
    END IF;
  END LOOP;
  RETURN d;
END $$;
REVOKE ALL ON FUNCTION public.cc_office_working_day(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cc_office_working_day(date) TO authenticated;

-- Repeating tasks: never due on a closed day.
CREATE OR REPLACE FUNCTION public.cc_generate_recurring()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r record;
  n integer;
  on_date date;
  due date;
  horizon integer;
  made integer := 0;
  firsts integer;
  holder uuid;
  role_title text;
  label text;
BEGIN
  -- Signed-in people must be on the team; the SQL Editor (no signed-in user) may run it too.
  IF auth.uid() IS NOT NULL AND NOT public.cc_can_view() THEN RETURN 0; END IF;
  FOR r IN SELECT * FROM public.cc_recurring WHERE active LOOP
    horizon := CASE r.cadence WHEN 'daily' THEN 2 WHEN 'weekly' THEN 14 WHEN 'biweekly' THEN 21
                              WHEN 'monthly' THEN 35 ELSE 56 END;
    SELECT person_id, title INTO holder, role_title FROM public.cc_roles WHERE id = r.role_id AND active;
    holder := coalesce(holder, r.person_id);
    SELECT count(*) INTO firsts FROM public.cc_tasks WHERE recurring_id = r.id;
    n := 0;
    LOOP
      on_date := public.cc_recurring_date(r.cadence, r.anchor, n);
      n := n + 1;
      EXIT WHEN n > 2000;
      -- Daily repeats are weekdays only.
      CONTINUE WHEN r.cadence = 'daily' AND public.cc_office_working_day(on_date) <> on_date;  -- daily: weekdays the office is open
      due := on_date - r.lead_days;
      -- Work is scheduled Monday to Friday, and never while the office is closed.
      due := public.cc_office_working_day(due);  -- weekends and office closures move back to the last working day
      CONTINUE WHEN due < current_date;                      -- never back-fill
      EXIT WHEN due > current_date + horizon AND firsts > 0;  -- far enough ahead (the first one is always made)
      -- "· for Mon 14 Dec" only when the task is due ahead of the date it's for (e.g. newsletter copy).
      label := r.title || CASE WHEN r.lead_days > 0 THEN ' · for ' || to_char(on_date, 'Dy FMDD Mon') ELSE '' END;
      INSERT INTO public.cc_tasks (title, description, person_id, project_id, due, original_due, priority,
                                   source, owner_role, rule, recurring_id, recurring_on, updated_by)
      VALUES (left(label, 300), r.description, holder, r.project_id, due, due, r.priority,
              'recurring', role_title,
              'Repeats ' || CASE r.cadence WHEN 'daily' THEN 'every weekday' WHEN 'biweekly' THEN 'every 2 weeks'
                                 ELSE r.cadence END
                || CASE WHEN r.lead_days > 0 THEN ', due ' || r.lead_days || ' days before' ELSE '' END,
              r.id, on_date, 'Repeating task')
      ON CONFLICT DO NOTHING;
      IF FOUND THEN made := made + 1; firsts := firsts + 1; END IF;
      EXIT WHEN due > current_date + horizon;
    END LOOP;
  END LOOP;
  RETURN made;
END;
$function$;

-- Existing open tasks.
DO $$
DECLARE t record; new_due date; new_from date;
BEGIN
  FOR t IN
    SELECT id, due, active_from, source, due_rule FROM public.cc_tasks
    WHERE NOT removed AND status <> 'done'
      AND (public.cc_office_working_day(due) IS DISTINCT FROM due AND extract(isodow FROM due) < 6
           OR public.cc_office_working_day(active_from) IS DISTINCT FROM active_from AND extract(isodow FROM active_from) < 6)
  LOOP
    -- A step on the event's own day stays where it is.
    CONTINUE WHEN t.source = 'workflow' AND (t.due_rule->>'k' = 'day'
      OR (t.due_rule->>'k' IN ('before', 'after') AND coalesce((t.due_rule->>'d')::int, 0) = 0));
    new_due := public.cc_office_working_day(t.due);
    new_from := public.cc_office_working_day(t.active_from);
    UPDATE public.cc_tasks SET due = new_due, active_from = new_from, updated_at = now() WHERE id = t.id;
    IF new_due IS DISTINCT FROM t.due THEN
      INSERT INTO public.cc_activity (task_id, text, by_label)
      VALUES (t.id, 'Due moved from ' || to_char(t.due, 'FMDy FMDD Mon') || ' to ' || to_char(new_due, 'FMDy FMDD Mon')
                    || ': the office is closed then', 'Command Centre');
    END IF;
  END LOOP;
END $$;

-- Check: open tasks still due while the office is closed (only steps on an event's own day should be listed).
SELECT t.id, t.title, t.due, t.source
FROM public.cc_tasks t
WHERE NOT t.removed AND t.status <> 'done'
  AND EXISTS (SELECT 1 FROM public.custom_events e WHERE e.category = 'teamaway' AND t.due BETWEEN e.date AND coalesce(e.end_date, e.date));


-- ==================== 13. 20261214_email_main_tasks.sql ====================

-- Email work in every workflow becomes one main task for Kevin with steps:
--   * copy (writing the emails)            → Lyn     (member-comms; not for the NZ Sales Tour)
--   * graphics (email banners)             → Albert  (graphic-designer)
--   * set up / test / schedule / send      → Kevin   (crm-automations)
-- A main task is done by itself once all its steps are done. Existing copy, banner and send steps are grouped
-- under the main task (not duplicated); a missing copy, graphics or Ontraport step is added.
-- Not changed: transactional or personal emails (Balesin invoice emails, speaker emails, support inbox
-- monitoring) and the promo SMS.
-- Only new projects get this: projects already approved from a workflow are never changed.
-- Every changed workflow gets a new revision and a history entry, so it can be restored from the Workflows page.
-- One self-contained statement (no helper tables or functions), so it runs as-is in the Supabase SQL editor.
-- Safe to re-run: steps that exist are not added again.
-- Needs the app version with main tasks in workflows (WfStep.parent).

DO $seed$
DECLARE
  ops jsonb := $ops$[
  {"main_desc": "Main task for this event's emails. Lyn writes the copy, Albert makes the graphics, then Kevin sets up, tests and schedules them in Ontraport. It is done by itself once all its steps are done."},
  {"op": "add", "wf": "ww", "stage_of": "WM03", "before": "WM03", "step": {"id": "WMEM", "t": "Emails: this month's newsletter email", "c": "EML", "when": {"k": "first", "d": 7}, "owner": "CRM Coordinator", "desc": "Main task for this event's emails. Lyn writes the copy, Albert makes the graphics, then Kevin sets up, tests and schedules them in Ontraport. It is done by itself once all its steps are done."}},
  {"op": "add", "wf": "ww", "stage_of": "WM03", "step": {"id": "WMEM1", "t": "Set up, test and schedule the newsletter email in Ontraport", "c": "EML", "when": {"k": "first", "d": 7}, "owner": "CRM Coordinator", "desc": "Build the newsletter email in Ontraport with Lyn's copy and Albert's banner, send a test, then schedule it."}},
  {"op": "under", "wf": "ww", "main": "WMEM", "steps": ["WM03", "WM05", "WMEM1"]},
  {"op": "wait", "wf": "ww", "step": "WMEM1", "dep": "WM03"},
  {"op": "wait", "wf": "ww", "step": "WMEM1", "dep": "WM05"},
  {"op": "role", "wf": "ww", "steps": ["WMEM", "WMEM1"], "role": "crm-automations"},
  {"op": "role", "wf": "ww", "steps": ["WM03"], "role": "member-comms"},
  {"op": "role", "wf": "ww", "steps": ["WM05"], "role": "graphic-designer"},
  {"op": "add", "wf": "wle", "stage_of": "WL04", "before": "WL04", "step": {"id": "WLEM", "t": "Emails: this month's live event reminder emails", "c": "EML", "when": {"k": "first", "d": 14}, "owner": "CRM Coordinator", "desc": "Main task for this event's emails. Lyn writes the copy, Albert makes the graphics, then Kevin sets up, tests and schedules them in Ontraport. It is done by itself once all its steps are done."}},
  {"op": "add", "wf": "wle", "stage_of": "WL04", "before": "WL04", "step": {"id": "WLEM1", "t": "Write the reminder email copy for this month's live events", "c": "EML", "when": {"k": "first", "d": 21}, "owner": "Member Comms", "desc": "Copy for the automated reminder emails (topics, dates, times; the Zoom links are added in Ontraport)."}},
  {"op": "under", "wf": "wle", "main": "WLEM", "steps": ["WLEM1", "WL05", "WL04", "WL09"]},
  {"op": "wait", "wf": "wle", "step": "WL04", "dep": "WLEM1"},
  {"op": "wait", "wf": "wle", "step": "WL04", "dep": "WL05"},
  {"op": "role", "wf": "wle", "steps": ["WLEM", "WL04", "WL09"], "role": "crm-automations"},
  {"op": "role", "wf": "wle", "steps": ["WLEM1"], "role": "member-comms"},
  {"op": "role", "wf": "wle", "steps": ["WL05"], "role": "graphic-designer"},
  {"op": "add", "wf": "conf", "stage_of": "C18", "before": "C18", "step": {"id": "CEM", "t": "Emails: conference email campaign (sequences and promo sends)", "c": "EML", "when": {"k": "day"}, "owner": "CRM Coordinator", "desc": "Main task for this event's emails. Lyn writes the copy, Albert makes the graphics, then Kevin sets up, tests and schedules them in Ontraport. It is done by itself once all its steps are done."}},
  {"op": "add", "wf": "conf", "stage_of": "C12", "step": {"id": "CEM1", "t": "Set up and test the confirmation, reminder and promo email sequences in Ontraport", "c": "EML", "when": {"k": "before", "d": 80}, "owner": "CRM Coordinator", "desc": "Build the sequences with the approved copy and banner, send tests, then schedule them."}},
  {"op": "under", "wf": "conf", "main": "CEM", "steps": ["C08", "C10", "C11", "C12", "C13", "C30", "CEM1", "C18", "C19", "C20", "C21", "C22", "C23"]},
  {"op": "wait", "wf": "conf", "step": "CEM1", "dep": "C08"},
  {"op": "wait", "wf": "conf", "step": "CEM1", "dep": "C10"},
  {"op": "wait", "wf": "conf", "step": "CEM1", "dep": "C11"},
  {"op": "wait", "wf": "conf", "step": "CEM1", "dep": "C12"},
  {"op": "role", "wf": "conf", "steps": ["CEM", "CEM1", "C18", "C19", "C20", "C21", "C22", "C23"], "role": "crm-automations"},
  {"op": "role", "wf": "conf", "steps": ["C10", "C11", "C12", "C13", "C30"], "role": "member-comms"},
  {"op": "role", "wf": "conf", "steps": ["C08"], "role": "graphic-designer"},
  {"op": "add", "wf": "intlconf", "stage_of": "C18", "before": "C18", "step": {"id": "CEM", "t": "Emails: conference email campaign (sequences and promo sends)", "c": "EML", "when": {"k": "day"}, "owner": "CRM Coordinator", "desc": "Main task for this event's emails. Lyn writes the copy, Albert makes the graphics, then Kevin sets up, tests and schedules them in Ontraport. It is done by itself once all its steps are done."}},
  {"op": "add", "wf": "intlconf", "stage_of": "C12", "step": {"id": "CEM1", "t": "Set up and test the confirmation, reminder and promo email sequences in Ontraport", "c": "EML", "when": {"k": "before", "d": 80}, "owner": "CRM Coordinator", "desc": "Build the sequences with the approved copy and banner, send tests, then schedule them."}},
  {"op": "under", "wf": "intlconf", "main": "CEM", "steps": ["C08", "C10", "C11", "C12", "C13", "C30", "CEM1", "C18", "C19", "C20", "C21", "C22", "C23"]},
  {"op": "wait", "wf": "intlconf", "step": "CEM1", "dep": "C08"},
  {"op": "wait", "wf": "intlconf", "step": "CEM1", "dep": "C10"},
  {"op": "wait", "wf": "intlconf", "step": "CEM1", "dep": "C11"},
  {"op": "wait", "wf": "intlconf", "step": "CEM1", "dep": "C12"},
  {"op": "role", "wf": "intlconf", "steps": ["CEM", "CEM1", "C18", "C19", "C20", "C21", "C22", "C23"], "role": "crm-automations"},
  {"op": "role", "wf": "intlconf", "steps": ["C10", "C11", "C12", "C13", "C30"], "role": "member-comms"},
  {"op": "role", "wf": "intlconf", "steps": ["C08"], "role": "graphic-designer"},
  {"op": "add", "wf": "masters", "stage_of": "MR07", "before": "MR07", "step": {"id": "MREM", "t": "Emails: Masters Retreat invitation emails", "c": "EML", "when": {"k": "before", "d": 60}, "owner": "CRM Coordinator", "desc": "Main task for this event's emails. Lyn writes the copy, Albert makes the graphics, then Kevin sets up, tests and schedules them in Ontraport. It is done by itself once all its steps are done."}},
  {"op": "under", "wf": "masters", "main": "MREM", "steps": ["MR03", "MR05", "MR07", "MR11"]},
  {"op": "role", "wf": "masters", "steps": ["MREM", "MR07", "MR11"], "role": "crm-automations"},
  {"op": "role", "wf": "masters", "steps": ["MR05"], "role": "member-comms"},
  {"op": "role", "wf": "masters", "steps": ["MR03"], "role": "graphic-designer"},
  {"op": "drop", "wf": "nztour", "steps": ["NZTEM1", "NZTPE1"]},
  {"op": "add", "wf": "nztour", "stage_of": "NZT14", "before": "NZT14", "step": {"id": "NZTEM", "t": "Emails: NZ tour promo emails", "c": "EML", "when": {"k": "first", "d": 49}, "owner": "CRM Coordinator", "desc": "Main task for these emails. Albert makes the banners, then Kevin sets up, tests and sends them in Ontraport. It is done by itself once all its steps are done."}},
  {"op": "add", "wf": "nztour", "stage_of": "NZT14", "before": "NZT14", "step": {"id": "NZTEM2", "t": "Create the NZ tour promo email banners", "c": "GFX", "when": {"k": "first", "d": 56}, "owner": "Graphics Designer"}},
  {"op": "under", "wf": "nztour", "main": "NZTEM", "steps": ["NZTEM2", "NZT14"]},
  {"op": "wait", "wf": "nztour", "step": "NZT14", "dep": "NZTEM2"},
  {"op": "add", "wf": "nztour", "stage_of": "NZTP5", "before": "NZTP5", "step": {"id": "NZTPEM", "t": "Emails: thank-you emails for this city", "c": "EML", "when": {"k": "after", "d": 1}, "owner": "CRM Coordinator", "desc": "Main task for these emails. Albert makes the banners, then Kevin sets up, tests and sends them in Ontraport. It is done by itself once all its steps are done."}},
  {"op": "add", "wf": "nztour", "stage_of": "NZTP5", "before": "NZTP5", "step": {"id": "NZTPE2", "t": "Create the thank-you email banner", "c": "GFX", "when": {"k": "before", "d": 3}, "owner": "Graphics Designer"}},
  {"op": "under", "wf": "nztour", "main": "NZTPEM", "steps": ["NZTPE2", "NZTP5"]},
  {"op": "wait", "wf": "nztour", "step": "NZTP5", "dep": "NZTPE2"},
  {"op": "role", "wf": "nztour", "steps": ["NZTEM", "NZT14", "NZTPEM", "NZTP5"], "role": "crm-automations"},
  {"op": "role", "wf": "nztour", "steps": ["NZTEM2", "NZTPE2"], "role": "graphic-designer"},
  {"op": "add", "wf": "ateam", "stage_of": "AT02", "before": "AT02", "step": {"id": "ATEM", "t": "Emails: this month's A-Team emails", "c": "EML", "when": {"k": "first", "d": 7}, "owner": "CRM Coordinator", "desc": "Main task for this event's emails. Lyn writes the copy, Albert makes the graphics, then Kevin sets up, tests and schedules them in Ontraport. It is done by itself once all its steps are done."}},
  {"op": "add", "wf": "ateam", "stage_of": "AT02", "before": "AT02", "step": {"id": "ATEM1", "t": "Write this month's A-Team reminder email copy (3-day and 24-hour)", "c": "EML", "when": {"k": "first", "d": 21}, "owner": "Member Comms"}},
  {"op": "add", "wf": "ateam", "stage_of": "AT02", "before": "AT02", "step": {"id": "ATEM2", "t": "Provide this month's A-Team email banner (season's approved design)", "c": "GFX", "when": {"k": "first", "d": 21}, "owner": "Graphics Designer"}},
  {"op": "under", "wf": "ateam", "main": "ATEM", "steps": ["ATEM1", "ATEM2", "AT02", "AT04"]},
  {"op": "wait", "wf": "ateam", "step": "AT02", "dep": "ATEM2"},
  {"op": "wait", "wf": "ateam", "step": "AT04", "dep": "ATEM1"},
  {"op": "role", "wf": "ateam", "steps": ["ATEM", "AT02", "AT04"], "role": "crm-automations"},
  {"op": "role", "wf": "ateam", "steps": ["ATEM1"], "role": "member-comms"},
  {"op": "role", "wf": "ateam", "steps": ["ATEM2"], "role": "graphic-designer"}
]$ops$::jsonb;
  ref jsonb;            -- the whole event reference
  orig jsonb;           -- WF before the changes
  roles_before jsonb := '{}';
  main_desc text;
  o jsonb; w jsonb; wid text; s text; p int[]; b int[]; m int[]; steps jsonb; aft jsonb; at int; pre text; d int;
  r record; changed text[] := '{}';
BEGIN
  SELECT value INTO ref FROM public.cc_settings WHERE key = 'eventref' FOR UPDATE;
  IF ref IS NULL THEN RAISE EXCEPTION 'The event reference (cc_settings eventref) is missing.'; END IF;
  orig := ref->'WF';
  main_desc := ops->0->>'main_desc';
  SELECT coalesce(jsonb_object_agg(k, public.cc_workflow_roles(k)), '{}') INTO roles_before FROM jsonb_object_keys(orig) k;

  -- Deep Dive, Online Round Table Day, Wealth Building Summit (and any copy of them):
  -- "Graphic assets (… email banners …)" (Albert) + "Email copies: …" (Lyn) + a new Ontraport step (Kevin).
  FOR r IN
    SELECT wk.key AS wid,
      (SELECT sp.v FROM jsonb_array_elements(wk.value->'stages') st(v), jsonb_array_elements(st.v->'steps') sp(v)
        WHERE sp.v->>'t' LIKE 'Email copies:%' AND sp.v->'when'->>'k' = 'before' LIMIT 1) AS copy,
      (SELECT sp.v->>'id' FROM jsonb_array_elements(wk.value->'stages') st(v), jsonb_array_elements(st.v->'steps') sp(v)
        WHERE sp.v->>'t' ILIKE 'Graphic assets%email banners%' LIMIT 1) AS gfx
    FROM jsonb_each(orig) wk
  LOOP
    CONTINUE WHEN r.copy IS NULL;
    pre := regexp_replace(r.copy->>'id', '[0-9]+$', '');
    d := greatest(coalesce((r.copy->'when'->>'d')::int, 8) - 7, 1);
    ops := jsonb_build_array(
      jsonb_build_object('op', 'add', 'wf', r.wid, 'stage_of', r.copy->>'id', 'before', coalesce(r.gfx, r.copy->>'id'),
        'step', jsonb_build_object('id', pre || 'EM', 't', 'Emails: promotional/newsletter, confirmation and reminder emails',
          'c', 'EML', 'when', jsonb_build_object('k', 'before', 'd', d), 'owner', 'CRM Coordinator', 'desc', main_desc)),
      jsonb_build_object('op', 'add', 'wf', r.wid, 'stage_of', r.copy->>'id',
        'step', jsonb_build_object('id', pre || 'EM1', 't', 'Set up, test and schedule the emails in Ontraport', 'c', 'EML',
          'when', jsonb_build_object('k', 'before', 'd', d), 'owner', 'CRM Coordinator',
          'desc', 'Build the promotional/newsletter, confirmation and reminder emails in Ontraport with the approved copy and banners, send a test, then schedule them.')),
      jsonb_build_object('op', 'under', 'wf', r.wid, 'main', pre || 'EM', 'steps', jsonb_build_array(r.gfx, r.copy->>'id', pre || 'EM1')),
      jsonb_build_object('op', 'wait', 'wf', r.wid, 'step', pre || 'EM1', 'dep', r.copy->>'id'),
      jsonb_build_object('op', 'wait', 'wf', r.wid, 'step', pre || 'EM1', 'dep', r.gfx),
      jsonb_build_object('op', 'role', 'wf', r.wid, 'steps', jsonb_build_array(pre || 'EM', pre || 'EM1'), 'role', 'crm-automations'),
      jsonb_build_object('op', 'role', 'wf', r.wid, 'steps', jsonb_build_array(r.copy->>'id'), 'role', 'member-comms'),
      jsonb_build_object('op', 'role', 'wf', r.wid, 'steps', jsonb_build_array(r.gfx), 'role', 'graphic-designer')
    ) || ops;
  END LOOP;

  FOR o IN SELECT v FROM jsonb_array_elements(ops) v WHERE v ? 'op' LOOP
    wid := o->>'wf';
    w := ref->'WF'->wid;
    CONTINUE WHEN w IS NULL;

    IF o->>'op' = 'add' THEN
      -- add a step (unless one with its id exists) to the stage of another step, before a given step
      SELECT ARRAY[(st.i - 1)::int, (sp.j - 1)::int] INTO p FROM jsonb_array_elements(w->'stages') WITH ORDINALITY st(v, i),
        jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j) WHERE sp.v->>'id' = o->'step'->>'id' LIMIT 1;
      CONTINUE WHEN p IS NOT NULL;
      SELECT ARRAY[(st.i - 1)::int, (sp.j - 1)::int] INTO m FROM jsonb_array_elements(w->'stages') WITH ORDINALITY st(v, i),
        jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j) WHERE sp.v->>'id' = o->>'stage_of' LIMIT 1;
      CONTINUE WHEN m IS NULL;
      b := NULL;
      SELECT ARRAY[(st.i - 1)::int, (sp.j - 1)::int] INTO b FROM jsonb_array_elements(w->'stages') WITH ORDINALITY st(v, i),
        jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j) WHERE sp.v->>'id' = o->>'before' LIMIT 1;
      steps := w->'stages'->m[1]->'steps';
      at := CASE WHEN b IS NOT NULL AND b[1] = m[1] THEN b[2] ELSE jsonb_array_length(steps) END;
      SELECT jsonb_agg(v ORDER BY ord) INTO steps FROM (
        SELECT v, (i - 1)::numeric AS ord FROM jsonb_array_elements(steps) WITH ORDINALITY e(v, i)
        UNION ALL SELECT o->'step', at - 0.5) x;
      w := jsonb_set(w, ARRAY['stages', m[1]::text, 'steps'], steps);

    ELSIF o->>'op' = 'under' THEN
      -- make steps subtasks of a main step
      SELECT ARRAY[(st.i - 1)::int, (sp.j - 1)::int] INTO m FROM jsonb_array_elements(w->'stages') WITH ORDINALITY st(v, i),
        jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j) WHERE sp.v->>'id' = o->>'main' LIMIT 1;
      CONTINUE WHEN m IS NULL;
      FOR s IN SELECT jsonb_array_elements_text(o->'steps') LOOP
        p := NULL;
        SELECT ARRAY[(st.i - 1)::int, (sp.j - 1)::int] INTO p FROM jsonb_array_elements(w->'stages') WITH ORDINALITY st(v, i),
          jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j) WHERE sp.v->>'id' = s LIMIT 1;
        IF p IS NOT NULL THEN
          w := jsonb_set(w, ARRAY['stages', p[1]::text, 'steps', p[2]::text, 'parent'], to_jsonb(o->>'main'));
        END IF;
      END LOOP;

    ELSIF o->>'op' = 'wait' THEN
      -- a step also waits for another
      p := NULL; m := NULL;
      SELECT ARRAY[(st.i - 1)::int, (sp.j - 1)::int] INTO p FROM jsonb_array_elements(w->'stages') WITH ORDINALITY st(v, i),
        jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j) WHERE sp.v->>'id' = o->>'step' LIMIT 1;
      SELECT ARRAY[(st.i - 1)::int, (sp.j - 1)::int] INTO m FROM jsonb_array_elements(w->'stages') WITH ORDINALITY st(v, i),
        jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j) WHERE sp.v->>'id' = o->>'dep' LIMIT 1;
      CONTINUE WHEN p IS NULL OR m IS NULL;
      aft := coalesce(w->'stages'->p[1]->'steps'->p[2]->'after', '[]');
      CONTINUE WHEN aft ? (o->>'dep');
      w := jsonb_set(w, ARRAY['stages', p[1]::text, 'steps', p[2]::text, 'after'], aft || to_jsonb(o->>'dep'));

    ELSIF o->>'op' = 'drop' THEN
      -- remove steps (and anything waiting for them)
      SELECT jsonb_agg(jsonb_set(st.v, '{steps}', coalesce((
        SELECT jsonb_agg(CASE WHEN sp.v ? 'after' THEN jsonb_set(sp.v, '{after}', coalesce(
                   (SELECT jsonb_agg(a) FROM jsonb_array_elements_text(sp.v->'after') a
                     WHERE NOT (o->'steps') ? a), '[]')) ELSE sp.v END ORDER BY sp.j)
        FROM jsonb_array_elements(st.v->'steps') WITH ORDINALITY sp(v, j)
        WHERE NOT (o->'steps') ? (sp.v->>'id')), '[]')) ORDER BY st.i)
      INTO steps FROM jsonb_array_elements(w->'stages') WITH ORDINALITY st(v, i);
      w := jsonb_set(w, '{stages}', steps);
      DELETE FROM public.cc_step_roles
      WHERE workflow = wid AND step_id IN (SELECT jsonb_array_elements_text(o->'steps'));

    ELSIF o->>'op' = 'role' THEN
      -- who each step goes to (only steps that exist)
      INSERT INTO public.cc_step_roles (workflow, step_id, role_id)
      SELECT wid, x, o->>'role' FROM jsonb_array_elements_text(o->'steps') x
      WHERE EXISTS (SELECT 1 FROM public.cc_roles WHERE id = o->>'role')
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(w->'stages') st(v), jsonb_array_elements(st.v->'steps') sp(v)
                    WHERE sp.v->>'id' = x)
      ON CONFLICT (workflow, step_id) DO UPDATE SET role_id = excluded.role_id, updated_at = now();
    END IF;

    ref := jsonb_set(ref, ARRAY['WF', wid], w);
  END LOOP;

  -- Save: a new revision and a history entry for each changed workflow (as the Workflows page does).
  FOR wid IN SELECT k FROM jsonb_object_keys(ref->'WF') k LOOP
    CONTINUE WHEN (ref->'WF'->wid) - 'rev' = coalesce(orig->wid, '{}') - 'rev';
    ref := jsonb_set(ref, ARRAY['WF', wid],
      ((ref->'WF'->wid) - 'rev') || jsonb_build_object('rev', coalesce((orig->wid->>'rev')::int, 0) + 1));
    INSERT INTO public.cc_workflow_history (workflow, action, summary, previous, value, by_label, roles_before, roles_after)
    VALUES (wid, 'save', 'Email steps grouped under one main email task (Kevin), with copy (Lyn) and graphics (Albert) steps',
            orig->wid, ref->'WF'->wid, 'Command Centre', roles_before->wid, public.cc_workflow_roles(wid));
    changed := changed || wid;
  END LOOP;
  UPDATE public.cc_settings SET value = ref, updated_at = now() WHERE key = 'eventref';
  RAISE NOTICE 'Workflows changed: %', CASE WHEN cardinality(changed) = 0 THEN 'none (already done)' ELSE array_to_string(changed, ', ') END;
END
$seed$;

-- Check: each workflow's main email task and its steps.
SELECT w.key AS workflow, sp.v->>'parent' AS main_task, string_agg(sp.v->>'id', ', ') AS steps
FROM public.cc_settings s, jsonb_each(s.value->'WF') w,
     jsonb_array_elements(w.value->'stages') st(v), jsonb_array_elements(st.v->'steps') sp(v)
WHERE s.key = 'eventref' AND sp.v ? 'parent'
GROUP BY 1, 2 ORDER BY 1, 2;


-- ==================== 14. 20261214_01_cc_main_holder_waits.sql ====================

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


-- ==================== 15. 20261214_calendar_event_times.sql ====================

-- Calendar update (Dec 2026): correct times for these events, all in Sydney time.
--   Deep Dive                9:00am – 12:00pm
--   Workshop Wednesday       10:00am – 11:30am
--   AUS Sales Events         9:00am – 5:00pm
--   Wealth Building Summit   9:00am – 5:00pm
--   Work Week @ WrkPod       9:00am – 5:00pm
-- Only events from today on are changed (past events keep what they had). The Add event form already fills these
-- times in for new events of these types.
-- Safe to re-run. One statement, so it runs as-is in the Supabase SQL editor.

WITH t(category, time) AS (VALUES
  ('deepdive',  '09:00 – 12:00 (Sydney time)'),
  ('workshop',  '10:00 – 11:30 (Sydney time)'),
  ('ausevents', '09:00 – 17:00 (Sydney time)'),
  ('wealth',    '09:00 – 17:00 (Sydney time)'),
  ('workweek',  '09:00 – 17:00 (Sydney time)'))
UPDATE public.custom_events e
SET time = t.time, revision = coalesce(e.revision, 0) + 1
FROM t
WHERE e.category = t.category
  AND coalesce(e.end_date, e.date) >= current_date
  AND e.time IS DISTINCT FROM t.time
RETURNING e.category, e.title, e.date, e.time;


-- ==================== 16. 20261214_nsw_public_holidays_2027.sql ====================

-- NSW public holidays 2027 on the calendar (event type "Main Public Holiday (AU)", shown on the Master, Members,
-- Aus, NZ and Team calendars).
--   * Fixes the June holiday: the King's Birthday in NSW is the second Monday of June, Mon 14 June 2027
--     (it was on Mon 7 June, the Western Australia Day date).
--   * Adds the ones the 2027 Master Calendar didn't have: New Year's Day, Australia Day, Anzac Day, Labour Day,
--     and the additional days for Christmas and Boxing Day (which fall on a weekend in 2027).
--   * Easter (Good Friday to Easter Monday, 26–29 March) and Christmas/Boxing Day were already on the calendar.
-- Not included: the NSW Bank Holiday (Mon 2 Aug 2027), which is for banks only, not a general public holiday.
-- Safe to re-run: a holiday is only added if there isn't already one on that date. One statement, so it runs as-is
-- in the Supabase SQL editor.

WITH fix_june AS (
  UPDATE public.custom_events
  SET title = 'King''s Birthday', date = '2027-06-14', short = 'KING''S BIRTHDAY', location = 'NSW',
      revision = coalesce(revision, 0) + 1
  WHERE category = 'holiday' AND date = '2027-06-07'
    AND NOT EXISTS (SELECT 1 FROM public.custom_events WHERE category = 'holiday' AND date = '2027-06-14')
  RETURNING id, title, date
),
h(id, title, date, short) AS (VALUES
  ('nsw2027-new-years-day',      'New Year''s Day',                 date '2027-01-01', 'NEW YEAR''S DAY'),
  ('nsw2027-australia-day',      'Australia Day',                   date '2027-01-26', 'AUSTRALIA DAY'),
  ('nsw2027-anzac-day',          'Anzac Day',                       date '2027-04-25', 'ANZAC DAY'),
  ('nsw2027-labour-day',         'Labour Day',                      date '2027-10-04', 'LABOUR DAY'),
  ('nsw2027-christmas-extra',    'Christmas Day (additional day)',  date '2027-12-27', 'CHRISTMAS (ADDITIONAL DAY)'),
  ('nsw2027-boxing-day-extra',   'Boxing Day (additional day)',     date '2027-12-28', 'BOXING DAY (ADDITIONAL DAY)')),
added AS (
  INSERT INTO public.custom_events (id, series_id, title, date, end_date, time, location, category, description, short, show_in)
  SELECT h.id, h.id, h.title, h.date, NULL, 'All day', 'NSW', 'holiday', 'NSW public holiday.', h.short,
         ARRAY['members', 'aus', 'nz']
  FROM h
  WHERE NOT EXISTS (SELECT 1 FROM public.custom_events e
                    WHERE e.category = 'holiday' AND h.date BETWEEN e.date AND coalesce(e.end_date, e.date))
  ON CONFLICT (id) DO NOTHING
  RETURNING id, title, date
)
SELECT 'moved' AS change, title, date FROM fix_june
UNION ALL SELECT 'added', title, date FROM added
ORDER BY date;


-- ==================== 17. 20261214_ai_friday_2027.sql ====================

-- AI Friday 2027: every Friday from 15 January 2027 (10:00–11:30 Sydney time, online), except
--   * Fridays in a conference or special event week: when conference days or a special event fall on that Friday or
--     earlier that week (Monday–Thursday), e.g. Conference In-Person 1–4 Feb → no AI Friday on 5 Feb;
--     "special events": Int'l Conference / Balesin, Wealth Building Summit, Work Week @ WrkPod, iGrow,
--     Masters Retreat, Online Round Table Day;
--   * Fridays the office is closed, and public holidays (e.g. Good Friday).
-- The skipped dates are worked out from the calendar when this runs, so run it after the 2027 events are in.
-- Safe to re-run: a Friday that already has an AI Friday is left alone. One statement, so it runs as-is in the
-- Supabase SQL editor. The result lists every Friday and whether it was added or skipped (and why).

WITH fridays AS (
  SELECT d::date AS d FROM generate_series(date '2027-01-15', date '2027-12-31', interval '7 days') d
),
why AS (
  SELECT f.d,
    (SELECT string_agg(DISTINCT e.title, ', ') FROM public.custom_events e
      WHERE (e.category IN ('masterclass', 'blueprint', 'roundtable', 'conference', 'wealth', 'workweek', 'igrow',
                            'masters', 'mastersbalesin', 'onlineroundtable')
             OR e.day_categories && ARRAY['masterclass', 'blueprint', 'roundtable'])
        AND e.date <= f.d AND coalesce(e.end_date, e.date) >= f.d - 4) AS event_week,
    (SELECT string_agg(DISTINCT e.title, ', ') FROM public.custom_events e
      WHERE e.category = 'teamaway' AND f.d BETWEEN e.date AND coalesce(e.end_date, e.date)) AS office_closed,
    (SELECT string_agg(DISTINCT e.title, ', ') FROM public.custom_events e
      WHERE e.category IN ('holiday', 'publicholiday') AND f.d BETWEEN e.date AND coalesce(e.end_date, e.date)) AS holiday,
    EXISTS (SELECT 1 FROM public.custom_events e WHERE e.category = 'funwithai' AND e.date = f.d) AS already
  FROM fridays f
),
added AS (
  INSERT INTO public.custom_events (id, series_id, title, date, time, location, category, description, show_in, short, speaker)
  SELECT 'aifriday-' || to_char(w.d, 'YYYY-MM-DD'), 'aifriday-2027', 'AI Friday', w.d, '10:00 – 11:30 (Sydney time)',
         'Online', 'funwithai', 'Weekly AI Friday session.', ARRAY['members', 'aus', 'nz'], 'AI FRIDAY', 'Andrew Wadsworth'
  FROM why w
  WHERE w.event_week IS NULL AND w.office_closed IS NULL AND w.holiday IS NULL AND NOT w.already
  ON CONFLICT (id) DO NOTHING
  RETURNING date
)
SELECT to_char(w.d, 'Dy DD Mon YYYY') AS friday,
       CASE WHEN w.d IN (SELECT date FROM added) THEN 'added'
            WHEN w.already THEN 'already there'
            ELSE 'skipped: ' || coalesce('event week (' || w.event_week || ')', 'office closed', 'public holiday (' || w.holiday || ')')
       END AS result
FROM why w ORDER BY w.d;


-- ==================== 18. 20261214_ai_friday_speaker.sql ====================

-- Fun with AI Friday has a fixed speaker: Andrew Wadsworth. Sets it on every AI Friday from today on that has no
-- speaker yet (the Add event form fills it in for new ones). Shown on the event and at the top of its project.
-- Safe to re-run. One statement, so it runs as-is in the Supabase SQL editor.
UPDATE public.custom_events
SET speaker = 'Andrew Wadsworth', revision = coalesce(revision, 0) + 1
WHERE category = 'funwithai' AND coalesce(end_date, date) >= current_date AND coalesce(trim(speaker), '') = ''
RETURNING title, date, speaker;


-- ==================== 19. 20261214_02_leave_by_series.sql ====================

-- Leave page fix: count a leave request by its series, not only by its "main" row.
-- A multi-day leave entry that was moved or edited on the calendar is saved as one row per day (ids "…--2027-01-05"),
-- all sharing one series id, and none of them is the series' own row. The Command Centre Leave page, the leave
-- tracker and the leave preview only looked at rows whose id equals the series id, so those requests were missed
-- (the page showed 0 waiting while the calendar showed them).
-- Now: one request per series (its first day's row is the one approved or declined; approving updates every row of
-- the series), working days added up across its rows. Pending requests are always listed, even when they're in a
-- later leave year than the one shown.
-- Run in Supabase → SQL Editor. Safe to run again.

CREATE OR REPLACE FUNCTION public.leave_requests(p_on date DEFAULT current_date)
RETURNS TABLE (id text, owner_id uuid, person_name text, start_date date, end_date date, status text, note text,
               revision integer, working_days integer, unpaid integer, paid integer, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH yr AS (SELECT public.leave_year_start(p_on) AS ys),
  series AS (
    SELECT e.series_id,
      (array_agg(e.id ORDER BY e.date))[1] AS id,
      (array_agg(e.revision ORDER BY e.date))[1] AS revision,
      (array_agg(e.owner_id) FILTER (WHERE e.owner_id IS NOT NULL))[1] AS owner_id,
      max(e.person_name) AS person_name,
      min(e.date) AS start_date, max(coalesce(e.end_date, e.date)) AS end_date,
      CASE WHEN bool_or(e.leave_status = 'pending') OR bool_or(e.leave_status IS NULL) THEN 'pending'
           WHEN bool_or(e.leave_status = 'approved') THEN 'approved' ELSE 'declined' END AS status,
      coalesce(max(e.description), '') AS note, min(e.created_at) AS created_at
    FROM public.custom_events e
    WHERE public.leave_admin_access() AND e.team_kind = 'leave'
    GROUP BY e.series_id
  ),
  base AS (
    -- The leave year each request is counted in: the one shown, or (a pending request in another year) its own.
    SELECT s.*, y.ys AS year_start
    FROM series s, yr,
      LATERAL (SELECT CASE WHEN s.start_date <= (yr.ys + interval '1 year' - interval '1 day')::date AND s.end_date >= yr.ys
                           THEN yr.ys ELSE public.leave_year_start(s.start_date) END AS ys) y
    WHERE (s.start_date <= (yr.ys + interval '1 year' - interval '1 day')::date AND s.end_date >= yr.ys)
       OR s.status = 'pending'
  ),
  days AS (
    SELECT b.*, (SELECT coalesce(sum(public.leave_working_days(e.date, e.end_date, b.year_start,
                                    (b.year_start + interval '1 year' - interval '1 day')::date)), 0)::int
                 FROM public.custom_events e WHERE e.series_id = b.series_id AND e.team_kind = 'leave') AS days
    FROM base b
  ),
  counted AS (
    SELECT d.*,
      -- Unpaid days go to approved leave first, in date order (as the tracker counts). A pending request is shown
      -- as if approved next: after all of the person's approved leave and their earlier pending requests.
      CASE WHEN d.status = 'pending'
        THEN coalesce(sum(CASE WHEN d.status = 'approved' THEN d.days ELSE 0 END)
               OVER (PARTITION BY coalesce(d.owner_id::text, lower(trim(d.person_name))), d.year_start), 0)
           + coalesce(sum(CASE WHEN d.status = 'pending' THEN d.days ELSE 0 END)
               OVER (PARTITION BY coalesce(d.owner_id::text, lower(trim(d.person_name))), d.year_start
                     ORDER BY d.start_date, d.created_at ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)
        ELSE coalesce(sum(CASE WHEN d.status = 'approved' THEN d.days ELSE 0 END)
               OVER (PARTITION BY coalesce(d.owner_id::text, lower(trim(d.person_name))), d.year_start
                     ORDER BY d.start_date, d.created_at ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)
      END::int AS before
    FROM days d
  )
  SELECT c.id, c.owner_id, c.person_name, c.start_date, c.end_date, c.status, c.note, c.revision, c.days,
         CASE WHEN c.status = 'declined' THEN 0 ELSE least(c.days, greatest(0, 5 - c.before)) END,
         CASE WHEN c.status = 'declined' THEN 0 ELSE c.days - least(c.days, greatest(0, 5 - c.before)) END,
         c.created_at
  FROM counted c
  ORDER BY c.start_date DESC, c.person_name
$$;

CREATE OR REPLACE FUNCTION public.leave_tracker(p_on date DEFAULT current_date)
RETURNS TABLE (owner_id uuid, person_name text, year_start date, year_end date, approved_days integer,
               pending_days integer, unpaid_used integer, unpaid_left integer, paid_days integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH yr AS (SELECT public.leave_year_start(p_on) AS ys, (public.leave_year_start(p_on) + interval '1 year' - interval '1 day')::date AS ye),
  rows AS (
    -- One row per person: by their sign-in, or by name for leave an admin entered without one. Every row of a
    -- request counts (a moved multi-day request is saved as one row per day).
    SELECT (array_agg(e.owner_id) FILTER (WHERE e.owner_id IS NOT NULL))[1] AS owner_id, max(e.person_name) AS person_name,
      sum(CASE WHEN e.leave_status = 'approved' THEN public.leave_working_days(e.date, e.end_date, yr.ys, yr.ye) ELSE 0 END)::int AS approved_days,
      sum(CASE WHEN coalesce(e.leave_status, 'pending') = 'pending' THEN public.leave_working_days(e.date, e.end_date, yr.ys, yr.ye) ELSE 0 END)::int AS pending_days
    FROM public.custom_events e, yr
    WHERE e.team_kind = 'leave'
      AND e.date <= yr.ye AND coalesce(e.end_date, e.date) >= yr.ys
      AND (public.leave_admin_access() OR e.owner_id = auth.uid())
    GROUP BY coalesce(e.owner_id::text, lower(trim(e.person_name)))
  )
  SELECT r.owner_id, r.person_name, yr.ys, yr.ye, r.approved_days, r.pending_days,
         least(5, r.approved_days), greatest(0, 5 - r.approved_days), greatest(0, r.approved_days - 5)
  FROM rows r, yr
  ORDER BY r.person_name
$$;

CREATE OR REPLACE FUNCTION public.leave_preview(p_owner uuid, p_start date, p_end date, p_exclude text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  who uuid := coalesce(p_owner, auth.uid());
  skip text := (SELECT series_id FROM public.custom_events WHERE id = p_exclude);
  ys date; ye date; days int; before int;
  total int := 0; unpaid int := 0; left_after int := NULL;
BEGIN
  IF p_start IS NULL OR p_end IS NULL OR p_end < p_start OR p_end > p_start + 365 THEN RETURN NULL; END IF;
  IF who IS DISTINCT FROM auth.uid() AND NOT (public.can_review_leave() OR public.can_edit_events(auth.uid())) THEN
    RAISE EXCEPTION 'You can only see your own leave';
  END IF;
  ys := public.leave_year_start(p_start);
  WHILE ys <= p_end LOOP
    ye := (ys + interval '1 year' - interval '1 day')::date;
    days := public.leave_working_days(p_start, p_end, ys, ye);
    SELECT coalesce(sum(public.leave_working_days(e.date, e.end_date, ys, ye)), 0)::int INTO before
    FROM public.custom_events e
    WHERE e.team_kind = 'leave' AND e.owner_id = who
      AND e.leave_status IN ('approved', 'pending') AND e.series_id IS DISTINCT FROM skip
      AND e.date <= ye AND coalesce(e.end_date, e.date) >= ys;
    unpaid := unpaid + least(days, greatest(0, 5 - before));
    total := total + days;
    IF left_after IS NULL THEN left_after := greatest(0, 5 - before - days); END IF;
    ys := (ys + interval '1 year')::date;
  END LOOP;
  RETURN jsonb_build_object(
    'days', total, 'unpaid', unpaid, 'paid', total - unpaid,
    'unpaid_left_after', left_after, 'year_start', public.leave_year_start(p_start),
    'conferences', coalesce((SELECT jsonb_agg(jsonb_build_object('title', c.title, 'start', c.start_date, 'end', c.end_date))
                             FROM public.leave_conference_clash(p_start, p_end) c), '[]'::jsonb),
    'blocked', EXISTS (SELECT 1 FROM public.leave_conference_clash(p_start, p_end)) AND NOT public.can_edit_events(auth.uid()));
END $$;

REVOKE ALL ON FUNCTION public.leave_requests(date), public.leave_tracker(date), public.leave_preview(uuid, date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_requests(date), public.leave_tracker(date), public.leave_preview(uuid, date, date, text) TO authenticated;


-- ==================== 20. 20261214_03_workflow_automatic_tasks.sql ====================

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


COMMIT;

-- Check: what's in place now.
SELECT 'Leave page functions' AS item,
       (SELECT string_agg(p.proname, ', ' ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public' AND p.proname IN ('leave_admin_access', 'leave_requests', 'leave_tracker')) AS result
UNION ALL SELECT 'Workflows with automatic tasks',
       (SELECT string_agg(w.key, ', ' ORDER BY w.key) FROM public.cc_settings s, jsonb_each(s.value->'WF') w
         WHERE s.key = 'eventref' AND w.value ? 'auto')
UNION ALL SELECT 'Workflows with email main tasks',
       (SELECT string_agg(DISTINCT w.key, ', ') FROM public.cc_settings s, jsonb_each(s.value->'WF') w,
               jsonb_array_elements(w.value->'stages') st(v), jsonb_array_elements(st.v->'steps') sp(v)
         WHERE s.key = 'eventref' AND sp.v ? 'parent')
UNION ALL SELECT 'AI Fridays in 2027 (speaker set)',
       (SELECT count(*) || ' (' || count(*) FILTER (WHERE speaker = 'Andrew Wadsworth') || ')'
          FROM public.custom_events WHERE category = 'funwithai' AND date >= '2027-01-01')
UNION ALL SELECT 'Public holidays in 2027',
       (SELECT count(*)::text FROM public.custom_events WHERE category = 'holiday' AND date >= '2027-01-01' AND date < '2028-01-01')
UNION ALL SELECT 'Office closures',
       (SELECT string_agg(to_char(date, 'DD Mon YYYY') || ' – ' || to_char(coalesce(end_date, date), 'DD Mon YYYY'), '; ' ORDER BY date)
          FROM public.custom_events WHERE category = 'teamaway')
UNION ALL SELECT 'Leave requests waiting',
       (SELECT count(DISTINCT series_id)::text FROM public.custom_events WHERE team_kind = 'leave' AND leave_status = 'pending');
