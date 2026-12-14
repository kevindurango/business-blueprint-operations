-- Leave page fix: count a leave request by its series, not only by its "main" row.
-- A multi-day leave entry that was moved or edited on the calendar is saved as one row per day (ids "…--2027-01-05"),
-- all sharing one series id, and none of them is the series' own row. The Command Centre Leave page, the leave
-- tracker and the leave preview only looked at rows whose id equals the series id, so those requests were missed
-- (the page showed 0 waiting while the calendar showed them).
-- Now: one request per series (its first day's row is the one approved or declined; approving updates every row of
-- the series), working days added up across its rows. Pending requests are always listed, even when they're in a
-- later leave year than the one shown.
-- Run in Supabase → SQL Editor. Safe to run again.

CREATE OR REPLACE FUNCTION public.leave_requests(p_on date DEFAULT current_date)
RETURNS TABLE (id text, owner_id uuid, person_name text, start_date date, end_date date, status text, note text,
               revision integer, working_days integer, unpaid integer, paid integer, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH yr AS (SELECT public.leave_year_start(p_on) AS ys),
  series AS (
    SELECT e.series_id,
      (array_agg(e.id ORDER BY e.date))[1] AS id,
      (array_agg(e.revision ORDER BY e.date))[1] AS revision,
      (array_agg(e.owner_id) FILTER (WHERE e.owner_id IS NOT NULL))[1] AS owner_id,
      max(e.person_name) AS person_name,
      min(e.date) AS start_date, max(coalesce(e.end_date, e.date)) AS end_date,
      CASE WHEN bool_or(e.leave_status = 'pending') OR bool_or(e.leave_status IS NULL) THEN 'pending'
           WHEN bool_or(e.leave_status = 'approved') THEN 'approved' ELSE 'declined' END AS status,
      coalesce(max(e.description), '') AS note, min(e.created_at) AS created_at
    FROM public.custom_events e
    WHERE public.leave_admin_access() AND e.team_kind = 'leave'
    GROUP BY e.series_id
  ),
  base AS (
    -- The leave year each request is counted in: the one shown, or (a pending request in another year) its own.
    SELECT s.*, y.ys AS year_start
    FROM series s, yr,
      LATERAL (SELECT CASE WHEN s.start_date <= (yr.ys + interval '1 year' - interval '1 day')::date AND s.end_date >= yr.ys
                           THEN yr.ys ELSE public.leave_year_start(s.start_date) END AS ys) y
    WHERE (s.start_date <= (yr.ys + interval '1 year' - interval '1 day')::date AND s.end_date >= yr.ys)
       OR s.status = 'pending'
  ),
  days AS (
    SELECT b.*, (SELECT coalesce(sum(public.leave_working_days(e.date, e.end_date, b.year_start,
                                    (b.year_start + interval '1 year' - interval '1 day')::date)), 0)::int
                 FROM public.custom_events e WHERE e.series_id = b.series_id AND e.team_kind = 'leave') AS days
    FROM base b
  ),
  counted AS (
    SELECT d.*,
      -- Unpaid days go to approved leave first, in date order (as the tracker counts). A pending request is shown
      -- as if approved next: after all of the person's approved leave and their earlier pending requests.
      CASE WHEN d.status = 'pending'
        THEN coalesce(sum(CASE WHEN d.status = 'approved' THEN d.days ELSE 0 END)
               OVER (PARTITION BY coalesce(d.owner_id::text, lower(trim(d.person_name))), d.year_start), 0)
           + coalesce(sum(CASE WHEN d.status = 'pending' THEN d.days ELSE 0 END)
               OVER (PARTITION BY coalesce(d.owner_id::text, lower(trim(d.person_name))), d.year_start
                     ORDER BY d.start_date, d.created_at ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)
        ELSE coalesce(sum(CASE WHEN d.status = 'approved' THEN d.days ELSE 0 END)
               OVER (PARTITION BY coalesce(d.owner_id::text, lower(trim(d.person_name))), d.year_start
                     ORDER BY d.start_date, d.created_at ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)
      END::int AS before
    FROM days d
  )
  SELECT c.id, c.owner_id, c.person_name, c.start_date, c.end_date, c.status, c.note, c.revision, c.days,
         CASE WHEN c.status = 'declined' THEN 0 ELSE least(c.days, greatest(0, 5 - c.before)) END,
         CASE WHEN c.status = 'declined' THEN 0 ELSE c.days - least(c.days, greatest(0, 5 - c.before)) END,
         c.created_at
  FROM counted c
  ORDER BY c.start_date DESC, c.person_name
$$;

CREATE OR REPLACE FUNCTION public.leave_tracker(p_on date DEFAULT current_date)
RETURNS TABLE (owner_id uuid, person_name text, year_start date, year_end date, approved_days integer,
               pending_days integer, unpaid_used integer, unpaid_left integer, paid_days integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH yr AS (SELECT public.leave_year_start(p_on) AS ys, (public.leave_year_start(p_on) + interval '1 year' - interval '1 day')::date AS ye),
  rows AS (
    -- One row per person: by their sign-in, or by name for leave an admin entered without one. Every row of a
    -- request counts (a moved multi-day request is saved as one row per day).
    SELECT (array_agg(e.owner_id) FILTER (WHERE e.owner_id IS NOT NULL))[1] AS owner_id, max(e.person_name) AS person_name,
      sum(CASE WHEN e.leave_status = 'approved' THEN public.leave_working_days(e.date, e.end_date, yr.ys, yr.ye) ELSE 0 END)::int AS approved_days,
      sum(CASE WHEN coalesce(e.leave_status, 'pending') = 'pending' THEN public.leave_working_days(e.date, e.end_date, yr.ys, yr.ye) ELSE 0 END)::int AS pending_days
    FROM public.custom_events e, yr
    WHERE e.team_kind = 'leave'
      AND e.date <= yr.ye AND coalesce(e.end_date, e.date) >= yr.ys
      AND (public.leave_admin_access() OR e.owner_id = auth.uid())
    GROUP BY coalesce(e.owner_id::text, lower(trim(e.person_name)))
  )
  SELECT r.owner_id, r.person_name, yr.ys, yr.ye, r.approved_days, r.pending_days,
         least(5, r.approved_days), greatest(0, 5 - r.approved_days), greatest(0, r.approved_days - 5)
  FROM rows r, yr
  ORDER BY r.person_name
$$;

CREATE OR REPLACE FUNCTION public.leave_preview(p_owner uuid, p_start date, p_end date, p_exclude text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  who uuid := coalesce(p_owner, auth.uid());
  skip text := (SELECT series_id FROM public.custom_events WHERE id = p_exclude);
  ys date; ye date; days int; before int;
  total int := 0; unpaid int := 0; left_after int := NULL;
BEGIN
  IF p_start IS NULL OR p_end IS NULL OR p_end < p_start OR p_end > p_start + 365 THEN RETURN NULL; END IF;
  IF who IS DISTINCT FROM auth.uid() AND NOT (public.can_review_leave() OR public.can_edit_events(auth.uid())) THEN
    RAISE EXCEPTION 'You can only see your own leave';
  END IF;
  ys := public.leave_year_start(p_start);
  WHILE ys <= p_end LOOP
    ye := (ys + interval '1 year' - interval '1 day')::date;
    days := public.leave_working_days(p_start, p_end, ys, ye);
    SELECT coalesce(sum(public.leave_working_days(e.date, e.end_date, ys, ye)), 0)::int INTO before
    FROM public.custom_events e
    WHERE e.team_kind = 'leave' AND e.owner_id = who
      AND e.leave_status IN ('approved', 'pending') AND e.series_id IS DISTINCT FROM skip
      AND e.date <= ye AND coalesce(e.end_date, e.date) >= ys;
    unpaid := unpaid + least(days, greatest(0, 5 - before));
    total := total + days;
    IF left_after IS NULL THEN left_after := greatest(0, 5 - before - days); END IF;
    ys := (ys + interval '1 year')::date;
  END LOOP;
  RETURN jsonb_build_object(
    'days', total, 'unpaid', unpaid, 'paid', total - unpaid,
    'unpaid_left_after', left_after, 'year_start', public.leave_year_start(p_start),
    'conferences', coalesce((SELECT jsonb_agg(jsonb_build_object('title', c.title, 'start', c.start_date, 'end', c.end_date))
                             FROM public.leave_conference_clash(p_start, p_end) c), '[]'::jsonb),
    'blocked', EXISTS (SELECT 1 FROM public.leave_conference_clash(p_start, p_end)) AND NOT public.can_edit_events(auth.uid()));
END $$;

REVOKE ALL ON FUNCTION public.leave_requests(date), public.leave_tracker(date), public.leave_preview(uuid, date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_requests(date), public.leave_tracker(date), public.leave_preview(uuid, date, date, text) TO authenticated;
