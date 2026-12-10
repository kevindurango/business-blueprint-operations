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
