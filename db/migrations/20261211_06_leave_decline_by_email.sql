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
