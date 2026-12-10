-- A-Team meetings 2027 (Dec 2026).
-- NZ A-Teams: first Monday of the month, groups at 8AM, 9AM, 11AM, 12PM and 1PM (Auckland time).
-- AUS A-Teams: first Tuesday and first Thursday of the month, sessions at 8:00, 9:30, 11:00 AM, 2:00 and 3:30 PM (Sydney).
-- One calendar event per meeting day (36 in all), listing that day's times. NZ A-Teams have their own colour ("NZ A-Team
-- Meetings"); AUS A-Teams use the A-Team colour. NZ days show in the NZ view, AUS days in the Aus view, and both in
-- Operations, Members and the Master Calendar. Needs the app version with the NZ A-Team colour (merge first).
-- CLASHES: a meeting day that falls on a conference, public holiday, in-person NZ/AUS sales tour day, summit, retreat
-- or iGROW moves to the next week (and again if that week clashes too). Online sessions on the same day don't count.
--   * NZ Monday: moves to the next Monday.
--   * AUS Tuesday and Thursday move together and stay in the same week: if either clashes, both go to the Tuesday and
--     Thursday of one week (the first Tuesday's own week if the first Thursday came earlier, otherwise the week after),
--     a week later again until neither clashes.
-- Each moved event's description says where it moved from and why.
-- Run in Supabase -> SQL Editor. Safe to re-run: it recreates the A-Team days this file adds (ids cal2027-ateam-*),
-- so edits made to those events in the app are replaced. Nothing else on the calendar changes.

begin;

delete from public.custom_events where id like 'cal2027-ateam-%';

do $ateams$
declare
  m int;
  month_start date;
  mon date; tue date; thu date;      -- the usual days
  nz date; at date; ath date;        -- where they end up
  hit text; hit2 text; nz_note text; aus_note text;
  tries int;
  aus_times constant text := '8:00 AM, 9:30 AM, 11:00 AM, 2:00 PM, 3:30 PM (Sydney time)';
  nz_times constant text := '8:00 AM, 9:00 AM, 11:00 AM, 12:00 PM, 1:00 PM (Auckland time)';
begin
  -- What a meeting can't share a day with.
  create temp table if not exists ateam_blockers on commit drop as
  select x.date as from_date, coalesce(x.end_date, x.date) as to_date, x.title
  from public.custom_events x
  where x.team_kind is null
    and (x.category in ('masterclass', 'blueprint', 'conference', 'holiday', 'publicholiday', 'igrow', 'masters',
                        'mastersbalesin', 'wealth', 'ausevents')
         or (x.category = 'nzevents' and (x.title || ' ' || coalesce(x.location, '')) !~* 'online'));

  for m in 1..12 loop
    month_start := make_date(2027, m, 1);
    mon := month_start + ((8 - extract(isodow from month_start)::int) % 7);       -- first Monday
    tue := month_start + ((9 - extract(isodow from month_start)::int) % 7);       -- first Tuesday
    thu := month_start + ((11 - extract(isodow from month_start)::int) % 7);      -- first Thursday

    -- NZ: first Monday, a week later while it clashes
    nz := mon; nz_note := null; tries := 0;
    loop
      select string_agg(distinct title, ', ') into hit from ateam_blockers where nz between from_date and to_date;
      exit when hit is null or tries >= 4;
      nz_note := coalesce(nz_note || ' Then ', '') || 'moved from ' || to_char(nz, 'Dy FMDD Mon') || ' (' || hit || ').';
      nz := nz + 7; tries := tries + 1;
    end loop;

    -- AUS: first Tuesday and first Thursday; if either clashes, both move together within one week
    at := tue; ath := thu; aus_note := null; tries := 0;
    loop
      select string_agg(distinct title, ', ') into hit from ateam_blockers where at between from_date and to_date;
      select string_agg(distinct title, ', ') into hit2 from ateam_blockers where ath between from_date and to_date;
      exit when (hit is null and hit2 is null) or tries >= 4;
      aus_note := coalesce(aus_note || ' Then ', '') || 'rescheduled as a pair from '
        || concat_ws(' and ', to_char(at, 'Dy FMDD Mon') || coalesce(' (' || hit || ')', ''),
                              to_char(ath, 'Dy FMDD Mon') || coalesce(' (' || hit2 || ')', '')) || '.';
      -- Next try: the Tuesday and Thursday of one week. When the first Thursday came before the first Tuesday
      -- (a month starting on a Wednesday or Thursday), first try the Tuesday's own week; otherwise a week later.
      at := at + case when tries = 0 and thu < tue then 0 else 7 end;
      ath := at + 2;
      tries := tries + 1;
    end loop;

    insert into public.custom_events (id, series_id, title, date, time, location, category, description, short, show_in)
    values
      ('cal2027-ateam-nz-mon-' || mon, 'cal2027-ateam-nz-mon', 'NZ A-Team Meetings', nz, nz_times, '', 'nzateam',
       'NZ A-Teams, normally the first Monday of the month. Groups: A-Team Monday 8AM, 9AM, 11AM, 12PM and 1PM (Auckland time).'
         || coalesce(' ' || nz_note, ''), 'A-TEAM', '{operations,members,nz}'),
      ('cal2027-ateam-aus-tue-' || tue, 'cal2027-ateam-aus-tue', 'AUS A-Team Meetings', at, aus_times, '', 'ateam',
       'AUS A-Teams, normally the first Tuesday of the month. Sessions at 8:00 AM, 9:30 AM, 11:00 AM, 2:00 PM and 3:30 PM Sydney time.'
         || coalesce(' ' || aus_note, ''), 'A-TEAM', '{operations,members,aus}'),
      ('cal2027-ateam-aus-thu-' || thu, 'cal2027-ateam-aus-thu', 'AUS A-Team Meetings', ath, aus_times, '', 'ateam',
       'AUS A-Teams, normally the first Thursday of the month. Sessions at 8:00 AM, 9:30 AM, 11:00 AM, 2:00 PM and 3:30 PM Sydney time.'
         || coalesce(' ' || aus_note, ''), 'A-TEAM', '{operations,members,aus}')
    on conflict (id) do nothing;
  end loop;
end
$ateams$;

commit;

-- Check: expect 12 NZ and 24 AUS days, and the ones that moved
select title, count(*) from public.custom_events
where category in ('ateam', 'nzateam') and date >= '2027-01-01' and date < '2028-01-01' group by 1 order by 1;
select to_char(date, 'Dy DD Mon') as meeting, title, substring(description from '(moved from .*|rescheduled as a pair from .*)') as why
from public.custom_events where id like 'cal2027-ateam-%' and (description like '%moved from%' or description like '%rescheduled as a pair%')
order by date;
