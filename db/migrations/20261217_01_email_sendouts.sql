-- Email send-out dates for the Team calendar.
-- email_sendouts(from, to): one row per email going out between the two dates, for anyone on the team:
--   * Weekly Newsletter and Monthly Members Update: their send days, from their repeating tasks' schedule
--     (the day each repeat is "for"), so the whole year shows, not only the weeks already created;
--   * event promo emails (Conference and International Conference: 30 days, 3 weeks, 2 weeks, 1 week, 3 days,
--     on the day): the dates of those tasks in approved event projects;
--   * Weekly Newsletter / Monthly Members Update entries added on the calendar.
-- Read-only. Run in Supabase → SQL Editor. Safe to run again.

CREATE OR REPLACE FUNCTION public.email_sendouts(p_from date, p_to date)
RETURNS TABLE (day date, title text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  WITH ok AS (
    SELECT public.is_team_member() OR public.cc_can_view() AS yes
  ),
  series AS (
    -- One schedule per newsletter (its copy and graphics repeats share the send day).
    SELECT DISTINCT ON (split_part(r.title, ':', 1)) split_part(r.title, ':', 1) AS name, r.cadence, r.anchor
    FROM public.cc_recurring r
    WHERE r.active AND (r.title ILIKE 'Weekly Newsletter%' OR r.title ILIKE 'Monthly Members Update%')
    ORDER BY split_part(r.title, ':', 1), r.title
  ),
  newsletters AS (
    SELECT public.cc_recurring_date(s.cadence, s.anchor, n) AS day, s.name AS title
    FROM series s, generate_series(0, 1000) n
    WHERE public.cc_recurring_date(s.cadence, s.anchor, n) BETWEEN p_from AND p_to
  ),
  promos AS (
    SELECT t.due AS day,
           coalesce(nullif(p.event->>'title', ''), p.name) || ': ' || split_part(t.title, ' · ', 1) AS title
    FROM public.cc_tasks t
    JOIN public.cc_projects p ON p.id = t.project_id
    WHERE NOT t.removed AND p.status <> 'cancelled' AND t.due BETWEEN p_from AND p_to
      AND t.title ~* '^(promo email: |promo / speakers reveal email)'
  ),
  calendar AS (
    SELECT d::date AS day, e.title
    FROM public.custom_events e, generate_series(e.date, coalesce(e.end_date, e.date), interval '1 day') d
    WHERE e.category IN ('weeklynewsletter', 'membersupdate')
      AND d::date BETWEEN p_from AND p_to
  )
  SELECT DISTINCT x.day, x.title
  FROM (SELECT * FROM newsletters UNION ALL SELECT * FROM promos UNION ALL SELECT * FROM calendar) x, ok
  WHERE ok.yes
  ORDER BY 1, 2;
$$;
REVOKE ALL ON FUNCTION public.email_sendouts(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.email_sendouts(date, date) TO authenticated;
