-- Test leave clean-up, step 2 of 2: REMOVE every leave request (all are tests before the team starts), except
-- the requests in "keep" (copy a "request" value from step 1 into the list, e.g. ARRAY['custom-1234…']).
-- A backup is kept first (tables backup_test_leave_20261217 and backup_test_leave_notifications_20261217, not
-- readable from the app), so leave_3_restore.sql can bring everything back. Their leave notifications go too.
-- One self-contained block. Safe to run again (nothing left to remove the second time).
DO $leave$
DECLARE
  keep text[] := ARRAY[]::text[];   -- requests to keep (the "request" column from step 1)
  n int;
BEGIN
  EXECUTE 'CREATE TABLE IF NOT EXISTS public.backup_test_leave_20261217 AS SELECT * FROM public.custom_events WITH NO DATA';
  EXECUTE 'CREATE TABLE IF NOT EXISTS public.backup_test_leave_notifications_20261217 AS SELECT * FROM public.leave_notifications WITH NO DATA';
  EXECUTE 'ALTER TABLE public.backup_test_leave_20261217 ENABLE ROW LEVEL SECURITY';
  EXECUTE 'ALTER TABLE public.backup_test_leave_notifications_20261217 ENABLE ROW LEVEL SECURITY';

  EXECUTE 'INSERT INTO public.backup_test_leave_20261217
           SELECT * FROM public.custom_events WHERE team_kind = ''leave'' AND NOT (series_id = ANY ($1))' USING keep;
  EXECUTE 'INSERT INTO public.backup_test_leave_notifications_20261217
           SELECT n.* FROM public.leave_notifications n
           WHERE n.event_id IN (SELECT id FROM public.custom_events WHERE team_kind = ''leave'' AND NOT (series_id = ANY ($1)))'
    USING keep;

  DELETE FROM public.leave_notifications
  WHERE event_id IN (SELECT id FROM public.custom_events WHERE team_kind = 'leave' AND NOT (series_id = ANY (keep)));
  DELETE FROM public.custom_events WHERE team_kind = 'leave' AND NOT (series_id = ANY (keep));
  GET DIAGNOSTICS n = ROW_COUNT;
  RAISE NOTICE 'Leave rows removed: %', n;
END
$leave$;

SELECT 'Leave requests left' AS item, count(DISTINCT series_id)::text AS result
FROM public.custom_events WHERE team_kind = 'leave';
