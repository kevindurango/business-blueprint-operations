-- Undo the test leave clean-up: puts back every leave entry (and its notifications) from the backup.
-- The leave-approval email is paused while this runs, so restored requests don't send approval emails again.
DO $restore$
BEGIN
  EXECUTE 'ALTER TABLE public.custom_events DISABLE TRIGGER leave_webhook';
  EXECUTE 'INSERT INTO public.custom_events SELECT * FROM public.backup_test_leave_20261217 ON CONFLICT (id) DO NOTHING';
  EXECUTE 'INSERT INTO public.leave_notifications SELECT * FROM public.backup_test_leave_notifications_20261217 ON CONFLICT (id) DO NOTHING';
  EXECUTE 'ALTER TABLE public.custom_events ENABLE TRIGGER leave_webhook';
END
$restore$;

SELECT 'Leave requests now' AS item, count(DISTINCT series_id)::text AS result
FROM public.custom_events WHERE team_kind = 'leave';
