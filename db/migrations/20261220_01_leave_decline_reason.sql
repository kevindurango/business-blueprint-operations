-- Declining leave can include an optional reason, shown to the person in their in-app leave notice
-- ("Your leave for 3 – 7 Mar was declined: <reason>").
-- Adds leave_notifications.note and a 4-argument review_team_leave(id, revision, decision, note). The existing
-- 3-argument version is unchanged, so the app keeps working before and after this runs.
-- Run once in Supabase → SQL Editor. Safe to run again.

ALTER TABLE public.leave_notifications ADD COLUMN IF NOT EXISTS note text;

CREATE OR REPLACE FUNCTION public.review_team_leave(p_id text, p_revision integer, p_decision text, p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  entry public.custom_events;
  reason text := nullif(left(trim(coalesce(p_note, '')), 500), '');
BEGIN
  IF NOT public.can_review_leave() THEN
    RAISE EXCEPTION 'Only the leave reviewers can approve or decline leave';
  END IF;
  IF p_id IS NULL OR p_revision IS NULL OR p_decision IS NULL OR p_decision NOT IN ('approved', 'declined') THEN
    RAISE EXCEPTION 'Invalid decision';
  END IF;
  SELECT * INTO entry FROM public.custom_events WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR entry.team_kind IS DISTINCT FROM 'leave' OR entry.leave_status IS DISTINCT FROM 'pending'
     OR entry.revision <> p_revision THEN
    RAISE EXCEPTION 'This request has changed or already been reviewed';
  END IF;
  PERFORM set_config('app.team_write', 'allowed', true);
  UPDATE public.custom_events SET leave_status = p_decision WHERE series_id = entry.series_id;
  IF entry.owner_id IS NOT NULL THEN
    INSERT INTO public.leave_notifications (user_id, event_id, start_date, end_date, status, note)
    VALUES (entry.owner_id, entry.id, entry.date, coalesce(entry.end_date, entry.date), p_decision, reason);
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.review_team_leave(text, integer, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_team_leave(text, integer, text, text) TO authenticated;
