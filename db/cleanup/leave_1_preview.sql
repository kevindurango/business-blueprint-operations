-- Test leave clean-up, step 1 of 2: PREVIEW only (changes nothing).
-- Every leave request on the Team calendar, one row per request (a moved request is saved as one row per day),
-- with who created it. Step 2 removes ALL of these, except any request you list in its "keep" list.
SELECT e.series_id AS request, max(e.person_name) AS person, min(e.date) AS starts,
       max(coalesce(e.end_date, e.date)) AS ends, string_agg(DISTINCT e.leave_status, ', ') AS status,
       max(e.description) AS note, max(u.email) AS created_by, min(e.created_at)::date AS created
FROM public.custom_events e
LEFT JOIN auth.users u ON u.id = e.created_by
WHERE e.team_kind = 'leave'
GROUP BY e.series_id
ORDER BY starts;
