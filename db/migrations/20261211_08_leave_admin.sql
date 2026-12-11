-- Leave in the Command Centre admin panel (Team › Leave).
--   * leave_admin_access(): Command Centre admins, calendar editors and the leave reviewers.
--   * leave_tracker: those people see everyone (team members still see only themselves).
--   * leave_requests(p_on): every leave request in the leave year containing p_on (1 July – 30 June), including
--     declined ones, with working days and how many of them are unpaid / paid. The first 5 working days of
--     approved leave in the year (in date order) are unpaid, the rest paid; a pending request is shown as if it
--     were approved next.
-- Run once in Supabase → SQL Editor, after 20261211_07_leave_tracker.sql. Safe to run again.

CREATE OR REPLACE FUNCTION public.leave_admin_access() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.can_review_leave() OR public.can_edit_events(auth.uid()) OR coalesce(public.cc_is_admin(), false)
$$;

CREATE OR REPLACE FUNCTION public.leave_tracker(p_on date DEFAULT current_date)
RETURNS TABLE (owner_id uuid, person_name text, year_start date, year_end date, approved_days integer,
               pending_days integer, unpaid_used integer, unpaid_left integer, paid_days integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH yr AS (SELECT public.leave_year_start(p_on) AS ys, (public.leave_year_start(p_on) + interval '1 year' - interval '1 day')::date AS ye),
  rows AS (
    -- One row per person: by their sign-in, or by name for leave an admin entered without one.
    SELECT (array_agg(e.owner_id) FILTER (WHERE e.owner_id IS NOT NULL))[1] AS owner_id, max(e.person_name) AS person_name,
      sum(CASE WHEN e.leave_status = 'approved' THEN public.leave_working_days(e.date, e.end_date, yr.ys, yr.ye) ELSE 0 END)::int AS approved_days,
      sum(CASE WHEN e.leave_status = 'pending' THEN public.leave_working_days(e.date, e.end_date, yr.ys, yr.ye) ELSE 0 END)::int AS pending_days
    FROM public.custom_events e, yr
    WHERE e.team_kind = 'leave' AND e.id = e.series_id
      AND e.date <= yr.ye AND coalesce(e.end_date, e.date) >= yr.ys
      AND (public.leave_admin_access() OR e.owner_id = auth.uid())
    GROUP BY coalesce(e.owner_id::text, lower(trim(e.person_name)))
  )
  SELECT r.owner_id, r.person_name, yr.ys, yr.ye, r.approved_days, r.pending_days,
         least(5, r.approved_days), greatest(0, 5 - r.approved_days), greatest(0, r.approved_days - 5)
  FROM rows r, yr
  ORDER BY r.person_name
$$;

CREATE OR REPLACE FUNCTION public.leave_requests(p_on date DEFAULT current_date)
RETURNS TABLE (id text, owner_id uuid, person_name text, start_date date, end_date date, status text, note text,
               revision integer, working_days integer, unpaid integer, paid integer, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH yr AS (SELECT public.leave_year_start(p_on) AS ys, (public.leave_year_start(p_on) + interval '1 year' - interval '1 day')::date AS ye),
  base AS (
    SELECT e.id, e.owner_id, e.person_name, e.date, coalesce(e.end_date, e.date) AS end_date, e.leave_status,
           e.description, e.revision, e.created_at,
           public.leave_working_days(e.date, e.end_date, yr.ys, yr.ye) AS days
    FROM public.custom_events e, yr
    WHERE public.leave_admin_access()
      AND e.team_kind = 'leave' AND e.id = e.series_id
      AND e.date <= yr.ye AND coalesce(e.end_date, e.date) >= yr.ys
  ),
  counted AS (
    SELECT b.*,
      -- Unpaid days go to approved leave first, in date order (as the tracker counts). A pending request is
      -- shown as if approved next: after all of the person's approved leave and their earlier pending requests.
      CASE WHEN b.leave_status = 'pending'
        THEN coalesce(sum(CASE WHEN b.leave_status = 'approved' THEN b.days ELSE 0 END)
               OVER (PARTITION BY coalesce(b.owner_id::text, lower(trim(b.person_name)))), 0)
           + coalesce(sum(CASE WHEN b.leave_status = 'pending' THEN b.days ELSE 0 END)
               OVER (PARTITION BY coalesce(b.owner_id::text, lower(trim(b.person_name))) ORDER BY b.date, b.created_at
                     ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)
        ELSE coalesce(sum(CASE WHEN b.leave_status = 'approved' THEN b.days ELSE 0 END)
               OVER (PARTITION BY coalesce(b.owner_id::text, lower(trim(b.person_name))) ORDER BY b.date, b.created_at
                     ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)
      END::int AS before
    FROM base b
  )
  SELECT c.id, c.owner_id, c.person_name, c.date, c.end_date, coalesce(c.leave_status, 'pending'), coalesce(c.description, ''),
         c.revision, c.days,
         CASE WHEN c.leave_status = 'declined' THEN 0 ELSE least(c.days, greatest(0, 5 - c.before)) END,
         CASE WHEN c.leave_status = 'declined' THEN 0 ELSE c.days - least(c.days, greatest(0, 5 - c.before)) END,
         c.created_at
  FROM counted c
  ORDER BY c.date DESC, c.person_name
$$;

REVOKE ALL ON FUNCTION public.leave_admin_access(), public.leave_tracker(date), public.leave_requests(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_admin_access(), public.leave_tracker(date), public.leave_requests(date) TO authenticated;
