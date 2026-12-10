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
