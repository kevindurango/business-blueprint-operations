-- Delete postings waiting to be scheduled (or already scheduled) from the Marketing queue.
-- "Delete" moves the posting to Archived, so it's reversible: Undo straight after, or a manager restores it from
-- Archived later. The file stays in Google Drive.
-- Who: Marketing managers and schedulers (postings in Ready to schedule or Scheduled); video editors only their own
-- uploads that are still waiting to be scheduled.
-- Run once in Supabase → SQL Editor. Safe to run again.

CREATE OR REPLACE FUNCTION public.marketing_delete_queued(p_content uuid, p_restore boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c public.marketing_content;
  lvl text := coalesce(public.marketing_level(), '');
  st text;
BEGIN
  SELECT * INTO c FROM public.marketing_content WHERE id = p_content FOR UPDATE;
  IF NOT FOUND OR NOT public.marketing_can_view() THEN RAISE EXCEPTION 'Content not found'; END IF;
  -- The status that matters: now (deleting) or before it was deleted (restoring).
  st := CASE WHEN p_restore THEN c.archived_from ELSE c.status END;
  IF p_restore AND c.status <> 'archived' THEN RETURN; END IF;
  IF NOT p_restore AND c.status = 'archived' THEN RETURN; END IF;
  IF st IS NULL OR st NOT IN ('ready_to_schedule', 'scheduled') THEN
    RAISE EXCEPTION 'Only postings waiting to be scheduled, or scheduled, can be deleted here.';
  END IF;
  IF NOT (
    lvl IN ('manager', 'scheduler')
    OR (lvl = 'editor' AND st = 'ready_to_schedule' AND c.uploaded_by = public.cc_my_person())
  ) THEN
    RAISE EXCEPTION 'Only schedulers and Marketing managers can delete postings (video editors: only their own, before they''re scheduled).';
  END IF;
  PERFORM set_config('marketing.via_fn', 'on', true);
  IF p_restore THEN
    UPDATE public.marketing_content SET status = c.archived_from, archived_from = NULL WHERE id = p_content;
    PERFORM public.marketing_log(p_content, 'restored to the queue', 'status', 'archived', c.archived_from);
  ELSE
    UPDATE public.marketing_content SET status = 'archived', archived_from = c.status WHERE id = p_content;
    PERFORM public.marketing_log(p_content, 'deleted from the queue', 'status', c.status, 'archived');
  END IF;
  PERFORM set_config('marketing.via_fn', 'off', true);
END $$;

REVOKE ALL ON FUNCTION public.marketing_delete_queued(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.marketing_delete_queued(uuid, boolean) TO authenticated;
