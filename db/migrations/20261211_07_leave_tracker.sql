-- Leave tracker and conference blackout.
--   * Allowance per leave year (1 July to 30 June): the first 5 working days of leave are unpaid; any more leave in
--     that year is paid. Working days are Monday to Friday. Approved leave counts; pending leave is shown apart.
--   * Leave can't be booked from 7 days before a conference until the conference ends (Conference In-Person,
--     international conferences and Balesin trips). Admins can still add it.
-- Run once in Supabase → SQL Editor. Safe to run again.

-- The leave year a date falls in: 1 July to 30 June.
CREATE OR REPLACE FUNCTION public.leave_year_start(p_on date) RETURNS date
LANGUAGE sql IMMUTABLE AS $$
  SELECT make_date(CASE WHEN extract(month FROM p_on) >= 7 THEN extract(year FROM p_on)::int ELSE extract(year FROM p_on)::int - 1 END, 7, 1)
$$;

-- Monday-to-Friday days from p_start to p_end (inclusive), only those inside [p_from, p_to].
CREATE OR REPLACE FUNCTION public.leave_working_days(p_start date, p_end date, p_from date DEFAULT '-infinity', p_to date DEFAULT 'infinity')
RETURNS integer LANGUAGE sql IMMUTABLE AS $$
  SELECT count(*)::int FROM generate_series(greatest(p_start, p_from), least(coalesce(p_end, p_start), p_to), interval '1 day') d
  WHERE extract(isodow FROM d) < 6
$$;

-- Conferences that a leave from p_start to p_end would overlap, counting the 7 days before each one.
CREATE OR REPLACE FUNCTION public.leave_conference_clash(p_start date, p_end date)
RETURNS TABLE (title text, start_date date, end_date date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT e.title, e.date, coalesce(e.end_date, e.date)
  FROM public.custom_events e
  WHERE e.team_kind IS NULL
    AND (e.title ILIKE '%conference%' OR e.category = 'conference')
    AND NOT EXISTS (SELECT 1 FROM public.event_deletions x WHERE x.key = e.id)
    AND p_start <= coalesce(e.end_date, e.date)
    AND p_end >= e.date - 7
  ORDER BY e.date
$$;

-- Leave tracker rows: everyone for admins and leave reviewers, otherwise just your own.
CREATE OR REPLACE FUNCTION public.leave_tracker(p_on date DEFAULT current_date)
RETURNS TABLE (owner_id uuid, person_name text, year_start date, year_end date, approved_days integer,
               pending_days integer, unpaid_used integer, unpaid_left integer, paid_days integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH yr AS (SELECT public.leave_year_start(p_on) AS ys, (public.leave_year_start(p_on) + interval '1 year' - interval '1 day')::date AS ye),
  rows AS (
    SELECT e.owner_id, max(e.person_name) AS person_name,
      sum(CASE WHEN e.leave_status = 'approved' THEN public.leave_working_days(e.date, e.end_date, yr.ys, yr.ye) ELSE 0 END)::int AS approved_days,
      sum(CASE WHEN e.leave_status = 'pending' THEN public.leave_working_days(e.date, e.end_date, yr.ys, yr.ye) ELSE 0 END)::int AS pending_days
    FROM public.custom_events e, yr
    WHERE e.team_kind = 'leave' AND e.owner_id IS NOT NULL AND e.id = e.series_id
      AND e.date <= yr.ye AND coalesce(e.end_date, e.date) >= yr.ys
      AND (public.can_review_leave() OR public.can_edit_events(auth.uid()) OR e.owner_id = auth.uid())
    GROUP BY e.owner_id
  )
  SELECT r.owner_id, r.person_name, yr.ys, yr.ye, r.approved_days, r.pending_days,
         least(5, r.approved_days), greatest(0, 5 - r.approved_days), greatest(0, r.approved_days - 5)
  FROM rows r, yr
  ORDER BY r.person_name
$$;

-- What a leave request would mean: working days, how many unpaid / paid, and any conference clash.
-- Other leave in the same leave year (approved and pending, except p_exclude) uses the unpaid days first.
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
  -- Each leave year the request touches (a leave across 30 June / 1 July counts in both, separately).
  ys := public.leave_year_start(p_start);
  WHILE ys <= p_end LOOP
    ye := (ys + interval '1 year' - interval '1 day')::date;
    days := public.leave_working_days(p_start, p_end, ys, ye);
    SELECT coalesce(sum(public.leave_working_days(e.date, e.end_date, ys, ye)), 0)::int INTO before
    FROM public.custom_events e
    WHERE e.team_kind = 'leave' AND e.owner_id = who AND e.id = e.series_id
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

REVOKE ALL ON FUNCTION public.leave_conference_clash(date, date), public.leave_tracker(date), public.leave_preview(uuid, date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_conference_clash(date, date), public.leave_tracker(date), public.leave_preview(uuid, date, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.leave_year_start(date), public.leave_working_days(date, date, date, date) TO authenticated;

-- Saving leave: the conference blackout is checked here too, so it can't be skipped.
CREATE OR REPLACE FUNCTION public.save_team_entry(p_id text, p_kind text, p_name text, p_start date, p_end date, p_note text, p_location text, p_owner uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE existing public.custom_events; entry_id text; entry_owner uuid; sid text; version integer; next_status text; admin_access boolean; clash text;
BEGIN
 p_id:=NULLIF(p_id,''); IF NOT (public.is_team_member() OR public.can_edit_events(auth.uid())) THEN RAISE EXCEPTION 'Team access required'; END IF;
 admin_access:=public.can_edit_events(auth.uid());
 IF p_kind IS NULL OR p_name IS NULL OR p_start IS NULL OR p_end IS NULL OR p_note IS NULL OR p_location IS NULL OR p_kind NOT IN ('birthday','leave','travel') OR length(trim(p_name)) NOT BETWEEN 1 AND 150 OR length(p_note)>1000 OR length(p_location)>250 OR p_end<p_start OR p_end>p_start+365 THEN RAISE EXCEPTION 'Invalid team entry'; END IF;
 -- Leave can't be booked from 7 days before a conference until it ends (admins can still add it).
 IF p_kind='leave' AND NOT admin_access THEN
   SELECT string_agg(c.title || ' (' || to_char(c.start_date,'FMDD Mon') || CASE WHEN c.end_date<>c.start_date THEN ' to ' || to_char(c.end_date,'FMDD Mon YYYY') ELSE to_char(c.start_date,' YYYY') END || ')', '; ')
     INTO clash FROM public.leave_conference_clash(p_start, p_end) c;
   IF clash IS NOT NULL THEN
     RAISE EXCEPTION 'Leave can''t be booked from a week before a conference until it ends: %. Please choose other dates, or ask an admin.', clash;
   END IF;
 END IF;
 IF p_id IS NOT NULL THEN SELECT * INTO existing FROM public.custom_events WHERE id=p_id FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Entry not found'; END IF; END IF;
 IF p_id IS NOT NULL AND existing.team_kind IS NULL THEN RAISE EXCEPTION 'Not a team entry'; END IF;
 IF NOT admin_access AND (p_kind='birthday' OR (p_id IS NOT NULL AND (existing.owner_id IS DISTINCT FROM auth.uid() OR existing.team_kind='birthday'))) THEN RAISE EXCEPTION 'You can only change your own leave and travel'; END IF;
 IF p_owner IS NOT NULL AND NOT admin_access AND p_owner<>auth.uid() THEN RAISE EXCEPTION 'Cannot assign another owner'; END IF;
 entry_owner:=CASE WHEN admin_access THEN COALESCE(p_owner,existing.owner_id,auth.uid()) ELSE auth.uid() END;
 entry_id:=COALESCE(p_id,'custom-'||gen_random_uuid()::text); sid:=COALESCE(existing.series_id,entry_id); version:=COALESCE(existing.revision,0)+1; next_status:=CASE WHEN p_kind='leave' THEN 'pending' ELSE NULL END;
 PERFORM set_config('app.team_write','allowed',true);
 DELETE FROM public.custom_events WHERE series_id=sid AND id<>entry_id;
 INSERT INTO public.custom_events(id,series_id,title,date,end_date,time,location,category,description,created_by,show_in,team_kind,owner_id,person_name,leave_status,revision,short)
 VALUES(entry_id,sid,p_name,p_start,p_end,'All day',p_location,CASE p_kind WHEN 'birthday' THEN 'teambirthday' WHEN 'leave' THEN 'teamonleave' ELSE CASE lower(split_part(trim(p_name), ' ', 1)) WHEN 'dale' THEN 'daletravel' WHEN 'dean' THEN 'deantravel' ELSE 'teamtravel' END END,p_note,auth.uid(),ARRAY[]::text[],p_kind,entry_owner,p_name,next_status,version,upper(p_name))
 ON CONFLICT(id) DO UPDATE SET title=excluded.title,date=excluded.date,end_date=excluded.end_date,time=excluded.time,location=excluded.location,category=excluded.category,description=excluded.description,team_kind=excluded.team_kind,owner_id=excluded.owner_id,person_name=excluded.person_name,leave_status=excluded.leave_status,revision=excluded.revision,short=excluded.short;
 RETURN jsonb_build_object('id',entry_id,'revision',version,'status',next_status);
END $function$;
