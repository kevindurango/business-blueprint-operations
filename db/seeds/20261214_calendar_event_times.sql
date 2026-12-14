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
