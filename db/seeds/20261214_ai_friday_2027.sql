-- AI Friday 2027: every Friday from 15 January 2027 (10:00–11:30 Sydney time, online), except
--   * Fridays in a conference or special event week: when conference days or a special event fall on that Friday or
--     earlier that week (Monday–Thursday), e.g. Conference In-Person 1–4 Feb → no AI Friday on 5 Feb;
--     "special events": Int'l Conference / Balesin, Wealth Building Summit, Work Week @ WrkPod, iGrow,
--     Masters Retreat, Online Round Table Day;
--   * Fridays the office is closed, and public holidays (e.g. Good Friday).
-- The skipped dates are worked out from the calendar when this runs, so run it after the 2027 events are in.
-- Safe to re-run: a Friday that already has an AI Friday is left alone. One statement, so it runs as-is in the
-- Supabase SQL editor. The result lists every Friday and whether it was added or skipped (and why).

WITH fridays AS (
  SELECT d::date AS d FROM generate_series(date '2027-01-15', date '2027-12-31', interval '7 days') d
),
why AS (
  SELECT f.d,
    (SELECT string_agg(DISTINCT e.title, ', ') FROM public.custom_events e
      WHERE (e.category IN ('masterclass', 'blueprint', 'roundtable', 'conference', 'wealth', 'workweek', 'igrow',
                            'masters', 'mastersbalesin', 'onlineroundtable')
             OR e.day_categories && ARRAY['masterclass', 'blueprint', 'roundtable'])
        AND e.date <= f.d AND coalesce(e.end_date, e.date) >= f.d - 4) AS event_week,
    (SELECT string_agg(DISTINCT e.title, ', ') FROM public.custom_events e
      WHERE e.category = 'teamaway' AND f.d BETWEEN e.date AND coalesce(e.end_date, e.date)) AS office_closed,
    (SELECT string_agg(DISTINCT e.title, ', ') FROM public.custom_events e
      WHERE e.category IN ('holiday', 'publicholiday') AND f.d BETWEEN e.date AND coalesce(e.end_date, e.date)) AS holiday,
    EXISTS (SELECT 1 FROM public.custom_events e WHERE e.category = 'funwithai' AND e.date = f.d) AS already
  FROM fridays f
),
added AS (
  INSERT INTO public.custom_events (id, series_id, title, date, time, location, category, description, show_in, short, speaker)
  SELECT 'aifriday-' || to_char(w.d, 'YYYY-MM-DD'), 'aifriday-2027', 'AI Friday', w.d, '10:00 – 11:30 (Sydney time)',
         'Online', 'funwithai', 'Weekly AI Friday session.', ARRAY['members', 'aus', 'nz'], 'AI FRIDAY', 'Andrew Wadsworth'
  FROM why w
  WHERE w.event_week IS NULL AND w.office_closed IS NULL AND w.holiday IS NULL AND NOT w.already
  ON CONFLICT (id) DO NOTHING
  RETURNING date
)
SELECT to_char(w.d, 'Dy DD Mon YYYY') AS friday,
       CASE WHEN w.d IN (SELECT date FROM added) THEN 'added'
            WHEN w.already THEN 'already there'
            ELSE 'skipped: ' || coalesce('event week (' || w.event_week || ')', 'office closed', 'public holiday (' || w.holiday || ')')
       END AS result
FROM why w ORDER BY w.d;
