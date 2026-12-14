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
