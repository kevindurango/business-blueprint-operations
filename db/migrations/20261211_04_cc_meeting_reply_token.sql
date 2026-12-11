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
