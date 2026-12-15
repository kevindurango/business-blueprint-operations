-- Round Table Day and Online Round Table Day workflows, from "Round Table Day workflows" (built from the Round Table
-- Day emails, Oct to Dec 2026, and the 1Brain Events systems).
--
-- * Round Table Day (new): the in-person workshop day for Platinum members, the Thursday of each Conference
--   (The RoundHouse, UNSW). The app gives each conference's Round Table Day its own project ("Round Table Day
--   (Platinum Only) · Thu, 4 Feb 2027"). 12 steps. Platinum tier: waits for review in Events › To approve.
-- * Online Round Table Day (replaced): the Friday after each conference, on Zoom. Its old steps (copied from the
--   Deep Dive) are replaced by the 9 steps from the workflow. Projects already approved keep their tasks.
-- * "The year before: plan the mentors (Nov to Dec)" covers all six dates at once (3 in person, 3 online), so it's
--   5 yearly repeating tasks (Setup › Repeating tasks), from Nov 2027 for the 2028 mentors. Not one per event.
-- * The on-the-day column is not added: only the before and after steps become tasks.
-- * Roles: Team Leader & Project Manager (Monica), Management Assistant (Belle; also Dale's steps, which she
--   prepares and sends for him, and anything without another owner), CRM & Automations Champion (Kevin).
-- Needs the app version with Round Table Days (and the "November only" Mentor Dinner step).
-- Run in Supabase → SQL Editor. Safe to run again: nothing is replaced twice, and later edits are kept.

DO $rtd$
DECLARE
  rtd jsonb := $j${
 "label": "Round Table Day",
 "type": "rtd",
 "notes": [
  "The in-person workshop day for Platinum members, the Thursday of each Conference (The RoundHouse, UNSW). 30 to 35 mentors, one table each, five 50-minute sessions from 10:00am to 4:00pm Sydney time.",
  "Planning the mentors for the year (Nov to Dec) covers all six dates, so it's yearly repeating tasks, not part of each day. The on-the-day steps aren't tasks.",
  "Dale's steps go to the Management Assistant, who prepares and sends them for him."
 ],
 "stages": [
  {"name": "8 to 4 weeks out: confirm mentors", "steps": [
   {"id": "RT01", "t": "New mentors approved by Dale before any dates go out", "txt": "8 weeks out", "when": {"k": "before", "d": 56},
    "owner": "Founder & CEO (Dale), prepared by the Management Assistant", "desc": "Get Dale's OK on any new mentors before their dates are sent.", "src": "Round Table Day workflow"},
   {"id": "RT04", "t": "Mentor Dinner: venue options to Dale, invite, RSVPs and dietary needs (November only)", "txt": "6 weeks out", "when": {"k": "before", "d": 42},
    "owner": "Management Assistant", "months": [11], "desc": "Only for the November Round Table Day.", "src": "Round Table Day workflow"},
   {"id": "RT02", "t": "Mentor confirmation email: topics, Confirmation Form, setup, venue and parking, lunch setup and dietary needs", "txt": "4 weeks out", "when": {"k": "before", "d": 28},
    "owner": "Team Leader & Project Manager", "after": ["RT01"], "src": "Round Table Day workflow"},
   {"id": "RT03", "t": "Collect missing session titles, tidy them, send back for approval", "txt": "4 to 3 weeks out", "when": {"k": "before", "d": 24},
    "owner": "Team Leader & Project Manager", "after": ["RT02"], "src": "Round Table Day workflow"}
  ]},
  {"name": "Final 3 weeks: lock in and prepare", "steps": [
   {"id": "RT05", "t": "Chase mentors who haven't replied (2 weeks after the confirmation email)", "txt": "2 weeks out", "when": {"k": "before", "d": 14},
    "owner": "Team Leader & Project Manager", "after": ["RT02"], "src": "Round Table Day workflow"},
   {"id": "RT06", "t": "Day full? Offer the Online Round Table Day or a later date", "txt": "2 weeks out", "when": {"k": "before", "d": 14},
    "owner": "Team Leader & Project Manager", "src": "Round Table Day workflow"},
   {"id": "RT07", "t": "Final titles locked in the Round Table grid", "txt": "1 week out", "when": {"k": "before", "d": 7},
    "owner": "Team Leader & Project Manager", "after": ["RT03"], "src": "Round Table Day workflow"},
   {"id": "RT08", "t": "Mentor lunch catering ordered with dietary needs", "txt": "1 week out", "when": {"k": "before", "d": 7},
    "owner": "Management Assistant", "src": "Round Table Day workflow"},
   {"id": "RT09", "t": "Floor plan, power and flipcharts; laminated name signs for every table", "txt": "3 days out", "when": {"k": "before", "d": 3},
    "owner": "Management Assistant", "after": ["RT07"], "src": "Round Table Day workflow"},
   {"id": "RT10", "t": "Final chase: mentors who still haven't replied (3 days out)", "txt": "3 days out", "when": {"k": "before", "d": 3},
    "owner": "Team Leader & Project Manager", "src": "Round Table Day workflow"}
  ]},
  {"name": "After: wrap up", "steps": [
   {"id": "RT11", "t": "Photos on Flickr; Dale's thank-you to the mentors sent from his address", "txt": "Within a week", "when": {"k": "after", "d": 7},
    "owner": "Management Assistant (for Dale)", "src": "Round Table Day workflow"},
   {"id": "RT12", "t": "Mentor records and topics updated for next year's invites", "txt": "Within a week", "when": {"k": "after", "d": 7},
    "owner": "Management Assistant", "src": "Round Table Day workflow"}
  ]}
 ]
}$j$::jsonb;
  ortd jsonb := $j${
 "label": "Online Round Table Day",
 "type": "ortd",
 "notes": [
  "The online version for Platinum members, the Friday after each conference. Each mentor hosts a Zoom breakout room for five 50-minute sessions, 10:00am to 4:00pm Sydney time; members pick a room each session.",
  "Planning the mentors (Nov to Dec) is shared with the in-person days: yearly repeating tasks. The on-the-day steps aren't tasks."
 ],
 "stages": [
  {"name": "2 weeks out: reconfirm mentors", "steps": [
   {"id": "OD01", "t": "Details email to mentors: date, hours, session titles, reply to reconfirm", "txt": "2 weeks out", "when": {"k": "before", "d": 14},
    "owner": "Team Leader & Project Manager", "src": "Online Round Table Day workflow"},
   {"id": "OD03", "t": "Online Round Table Day date in Dale's monthly Member's Update Video", "txt": "2 weeks out", "when": {"k": "before", "d": 14},
    "owner": "Management Assistant (for Dale)", "src": "Online Round Table Day workflow"},
   {"id": "OD02", "t": "Session titles tidied and recorded in Infinity", "txt": "10 days out", "when": {"k": "before", "d": 10},
    "owner": "Management Assistant", "after": ["OD01"], "src": "Online Round Table Day workflow"}
  ]},
  {"name": "2 weeks to 1 day: members and Zoom", "steps": [
   {"id": "OD04", "t": "Ontraport emails: promo, then the Zoom link on the day (test first)", "txt": "10 days out", "when": {"k": "before", "d": 10},
    "owner": "CRM & Automations Champion", "src": "Online Round Table Day workflow"},
   {"id": "OD05", "t": "Agenda with mentors and topics at bburl.co/ortd", "txt": "1 week out", "when": {"k": "before", "d": 7},
    "owner": "Management Assistant", "after": ["OD02"], "src": "Online Round Table Day workflow"},
   {"id": "OD06", "t": "Chase mentors who haven't replied (3 days out)", "txt": "3 days out", "when": {"k": "before", "d": 3},
    "owner": "Team Leader & Project Manager", "src": "Online Round Table Day workflow"},
   {"id": "OD07", "t": "Zoom links to mentors (the day before, and 1 hour before the start)", "txt": "1 day out", "when": {"k": "before", "d": 1},
    "owner": "Management Assistant", "src": "Online Round Table Day workflow"}
  ]},
  {"name": "After: wrap up", "steps": [
   {"id": "OD08", "t": "Thank-you to the online mentors", "txt": "After", "when": {"k": "after", "d": 3},
    "owner": "Management Assistant", "src": "Online Round Table Day workflow"},
   {"id": "OD09", "t": "Mentor records and topics updated for next year's invites", "txt": "Within a week", "when": {"k": "after", "d": 7},
    "owner": "Management Assistant", "src": "Online Round Table Day workflow"}
  ]}
 ]
}$j$::jsonb;
  old jsonb;
  done text[] := '{}';
BEGIN
  -- Round Table Day: added once.
  IF NOT EXISTS (SELECT 1 FROM cc_settings WHERE key = 'eventref' AND value->'WF' ? 'rtd') THEN
    UPDATE cc_settings SET value = jsonb_set(value, '{WF,rtd}', rtd || '{"rev": 1}'::jsonb), updated_at = now()
    WHERE key = 'eventref';
    INSERT INTO cc_workflow_history (workflow, action, summary, previous, value, by_label)
    VALUES ('rtd', 'create', 'Round Table Day, from the Round Table Day workflow', NULL, rtd || '{"rev": 1}'::jsonb, 'Command Centre');
    done := array_append(done, 'Round Table Day workflow added');
  END IF;

  -- Online Round Table Day: replaced once (the old one was copied from the Deep Dive).
  SELECT value->'WF'->'ortd' INTO old FROM cc_settings WHERE key = 'eventref';
  IF old IS NULL OR NOT EXISTS (
       SELECT 1 FROM jsonb_array_elements(old->'stages') st, jsonb_array_elements(st->'steps') x WHERE x->>'id' = 'OD01') THEN
    UPDATE cc_settings
    SET value = jsonb_set(value, '{WF,ortd}', ortd || jsonb_build_object('rev', coalesce((old->>'rev')::int, 0) + 1)),
        updated_at = now()
    WHERE key = 'eventref';
    INSERT INTO cc_workflow_history (workflow, action, summary, previous, value, by_label)
    VALUES ('ortd', 'save', 'Replaced with the Online Round Table Day workflow (9 steps)', old,
            ortd || jsonb_build_object('rev', coalesce((old->>'rev')::int, 0) + 1), 'Command Centre');
    DELETE FROM cc_step_roles WHERE workflow = 'ortd' AND step_id NOT LIKE 'OD%';
    done := array_append(done, 'Online Round Table Day workflow replaced');
  END IF;

  -- Event types: Round Table Day uses its workflow (Platinum tier, reviewed before tasks are made).
  UPDATE cc_settings s
  SET value = jsonb_set(s.value, '{ETYPES}', (
        SELECT jsonb_agg(CASE
          WHEN e->>'id' = 'rtd' THEN e || '{"wf": "rtd", "tier": "plat", "info": "Round Table Day workflow. The Thursday of each in-person Conference, with its own project."}'::jsonb
          WHEN e->>'id' = 'ortd' THEN e || '{"wf": "ortd", "info": "Online Round Table Day workflow. The Friday after each conference."}'::jsonb
          ELSE e END ORDER BY i)
        FROM jsonb_array_elements(s.value->'ETYPES') WITH ORDINALITY x(e, i))),
      updated_at = now()
  WHERE s.key = 'eventref'
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(s.value->'ETYPES') e WHERE e->>'id' = 'rtd' AND e->>'wf' IS DISTINCT FROM 'rtd');
  IF FOUND THEN done := array_append(done, 'event types linked'); END IF;

  RAISE NOTICE 'Round Table Day: %', CASE WHEN cardinality(done) = 0 THEN 'nothing to do (already done)' ELSE array_to_string(done, ', ') END;
END
$rtd$;

-- Who does each step (kept if an admin changed it since).
INSERT INTO cc_step_roles (workflow, step_id, role_id)
SELECT v.w, v.s, v.r FROM (VALUES
    ('rtd', 'RT01', 'management-assistant'),
    ('rtd', 'RT02', 'team-leader'),
    ('rtd', 'RT03', 'team-leader'),
    ('rtd', 'RT04', 'management-assistant'),
    ('rtd', 'RT05', 'team-leader'),
    ('rtd', 'RT06', 'team-leader'),
    ('rtd', 'RT07', 'team-leader'),
    ('rtd', 'RT08', 'management-assistant'),
    ('rtd', 'RT09', 'management-assistant'),
    ('rtd', 'RT10', 'team-leader'),
    ('rtd', 'RT11', 'management-assistant'),
    ('rtd', 'RT12', 'management-assistant'),
    ('ortd', 'OD01', 'team-leader'),
    ('ortd', 'OD02', 'management-assistant'),
    ('ortd', 'OD03', 'management-assistant'),
    ('ortd', 'OD04', 'crm-automations'),
    ('ortd', 'OD05', 'management-assistant'),
    ('ortd', 'OD06', 'team-leader'),
    ('ortd', 'OD07', 'management-assistant'),
    ('ortd', 'OD08', 'management-assistant'),
    ('ortd', 'OD09', 'management-assistant')) v(w, s, r)
WHERE EXISTS (SELECT 1 FROM cc_roles WHERE id = v.r)
ON CONFLICT (workflow, step_id) DO NOTHING;

-- "The year before: plan the mentors (Nov to Dec)": once a year for all six dates (in person and online).
-- First due Nov–Dec 2027 (for the 2028 mentors); dates can be changed in Setup › Repeating tasks.
INSERT INTO cc_recurring (id, title, description, role_id, priority, cadence, anchor, lead_days, created_by)
VALUES
  ('rtd-mentor-thanks-yearly', 'Round Table mentors: thank-you to every mentor, with the Flickr photo album (for Dale)',
   'From Dale, sent by the Management Assistant, within a week of the year''s last Round Table Day.',
   'management-assistant', 'normal', 'annual', '2027-11-18', 0, 'Command Centre'),
  ('rtd-mentor-list-yearly', 'Round Table mentors for {next_year}: mentor list with a NOT ELIGIBLE column, reviewed by Dale',
   'Prepare the list for Dale to review before any invites go out.',
   'management-assistant', 'normal', 'annual', '2027-11-22', 0, 'Command Centre'),
  ('rtd-mentor-invites-yearly', 'Round Table mentors for {next_year}: personal invites to pick up to 3 of the 6 dates (in person and online)',
   'Personal invites with the {next_year} Round Table Day and Online Round Table Day dates; reply deadline about a week.',
   'management-assistant', 'normal', 'annual', '2027-11-29', 0, 'Command Centre'),
  ('rtd-mentor-replies-yearly', 'Round Table mentors for {next_year}: log replies and backup online dates in the RTD Mentors sheet, confirm dates, send last topics',
   'Log every reply (including backup online dates) in the RTD Mentors sheet, confirm each mentor''s dates and send the last topics.',
   'management-assistant', 'normal', 'annual', '2027-12-10', 0, 'Command Centre'),
  ('rtd-mentor-online-yearly', 'Round Table mentors for {next_year}: offer extra mentors from a full in-person day an online spot',
   'When an in-person day is full, offer those mentors an Online Round Table Day instead.',
   'team-leader', 'normal', 'annual', '2027-12-10', 0, 'Command Centre')
ON CONFLICT (id) DO NOTHING;

-- Check: the two workflows, their steps and roles, and Online Round Table Day projects already made (they keep
-- their old tasks).
SELECT 'workflow' AS kind, w.key AS what, (w.value->>'rev') AS detail,
       (SELECT count(*) FROM jsonb_array_elements(w.value->'stages') st, jsonb_array_elements(st->'steps') x)::text AS steps
FROM cc_settings s, jsonb_each(s.value->'WF') w WHERE s.key = 'eventref' AND w.key IN ('rtd', 'ortd')
UNION ALL
SELECT 'event type', e->>'id', e->>'tier', e->>'wf'
FROM cc_settings s, jsonb_array_elements(s.value->'ETYPES') e WHERE s.key = 'eventref' AND e->>'id' IN ('rtd', 'ortd')
UNION ALL
SELECT 'step roles', workflow, NULL, count(*)::text FROM cc_step_roles WHERE workflow IN ('rtd', 'ortd') GROUP BY workflow
UNION ALL
SELECT 'yearly task', id, anchor::text, role_id FROM cc_recurring WHERE id LIKE 'rtd-mentor-%'
UNION ALL
SELECT 'existing project', p.id, p.name, (SELECT count(*) FROM cc_tasks t WHERE t.project_id = p.id AND NOT t.removed)::text
FROM cc_projects p WHERE p.id LIKE 'wf-%ortd%' OR p.id LIKE 'wf-%-rtd'
ORDER BY 1, 2;
