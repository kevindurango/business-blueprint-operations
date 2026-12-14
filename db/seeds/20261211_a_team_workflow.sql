-- A-Team workflow, from the A-Team Process Workflow SOP (Business Blueprint standard operating procedure).
-- AUS and NZ A-Team meetings (event type "A-Teams") get one project per month:
--   once a month : update the A-Team website/registration page and the email banners
--   each session : Ontraport event, reminders (3-day email, 24-hour email, 2-hour SMS), capacity monitoring,
--                  the session itself (consultant, member support, tech support) and the follow-up afterwards
-- Once a year / once a season, as repeating tasks (Command Centre › Repeating tasks):
--   annual planning (start of the year), Zoom rooms for the year (1 week before the first session),
--   seasonal email banner & graphics (1 week before Summer, Autumn, Winter and Spring).
-- Owners follow the SOP and the job descriptions: OP Master = CRM & Automations Champion, Zoom Master = Outbound
-- Connections & Support Officer, Member Support Team = Member Concierge, consultant = Business Blueprint Consultant.
-- Run once in Supabase → SQL Editor, after the job descriptions update. Safe to run again (the workflow is only
-- added if it isn't there, so later edits are kept).

BEGIN;

UPDATE public.cc_settings
SET value = jsonb_set(value, '{WF,ateam}', $wf${
 "label": "A-Team (monthly)",
 "type": "ateam",
 "monthly": true,
 "notes": [
  "From the A-Team Process Workflow SOP. One project per month for the A-Team sessions (AUS and NZ).",
  "Annual planning, the yearly Zoom rooms and the seasonal banners are repeating tasks, not part of each month.",
  "Focus groups hold at most 10 members: close a session time on bburl.co/accountability once it's full."
 ],
 "stages": [
  {
   "name": "Month set-up",
   "scope": "month",
   "steps": [
    {"id": "AT01", "t": "Update the A-Team website and registration page for this month's sessions",
     "desc": "Current season and session details, dates and times.",
     "txt": "3 weeks before", "owner": "OP Master", "when": {"k": "first", "d": 21},
     "src": "A-Team Process Workflow · 4A Event setup"},
    {"id": "AT02", "t": "Update the A-Team email banners with the season's approved design",
     "desc": "Use the seasonal designs from the Graphic Designer.",
     "txt": "2 weeks before", "owner": "OP Master", "when": {"k": "first", "d": 14},
     "src": "A-Team Process Workflow · 4B Email & SMS reminder automation"}
   ]
  },
  {
   "name": "Before each session",
   "scope": "session",
   "steps": [
    {"id": "AT03", "t": "Set up the A-Team event in Ontraport",
     "desc": "Date, time and Zoom link; connect the right member registration form and event group.",
     "txt": "3 weeks before", "owner": "OP Master", "when": {"k": "before", "d": 21},
     "src": "A-Team Process Workflow · 4A Event setup"},
    {"id": "AT04", "t": "Schedule and test the reminders: 3-day email, 24-hour email, 2-hour SMS",
     "desc": "Check every reminder has the right session details and Zoom link, then test that members get them at the right times.",
     "txt": "1 week before", "owner": "OP Master", "when": {"k": "before", "d": 7}, "after": ["AT03"],
     "src": "A-Team Process Workflow · 4B Email & SMS reminder automation"},
    {"id": "AT05", "t": "Monitor focus-group registrations daily (max 10 per group)",
     "desc": "Check numbers every day until the session. When a group reaches 10, close that session time on bburl.co/accountability and point extra registrations to other times or groups.",
     "txt": "daily until the session", "owner": "OP Master", "when": {"k": "before", "d": 1}, "after": ["AT03"],
     "src": "A-Team Process Workflow · 4C Focus group capacity monitoring"}
   ]
  },
  {
   "name": "Session day",
   "scope": "session",
   "steps": [
    {"id": "AT06", "t": "Facilitate the session: open Zoom 10 minutes early, members share wins, challenges and focus",
     "desc": "Welcome members as they join and start on time. Guide the discussion with support and accountability.",
     "txt": "on the day", "owner": "Consultant", "when": {"k": "day"},
     "src": "A-Team Process Workflow · 5 A-Team session delivery"},
    {"id": "AT07", "t": "Session support: links, notes, action items and members who need help",
     "desc": "Prepare links, note resources and action items shared, and watch for members who need extra help. Book a separate support call when there isn't time in the session.",
     "txt": "on the day", "owner": "Member Support Team", "when": {"k": "day"},
     "src": "A-Team Process Workflow · 6 Member Support Team responsibilities"},
    {"id": "AT08", "t": "Technical support during the session",
     "desc": "Help the consultant with anything technical in the meeting.",
     "txt": "on the day", "owner": "Development & Automation Specialist", "when": {"k": "day"},
     "src": "A-Team Process Workflow · 6 Session support; job description (A-Team support)"}
   ]
  },
  {
   "name": "After the session",
   "scope": "session",
   "steps": [
    {"id": "AT09", "t": "Save the recording and session notes; update member records in Ontraport",
     "desc": "Review the notes and action items, and record them against the right members.",
     "txt": "1 day after", "owner": "Member Support Team", "when": {"k": "after", "d": 1}, "after": ["AT07"],
     "src": "A-Team Process Workflow · 6 Member records; 7 Post-session follow-up"},
    {"id": "AT10", "t": "Follow up support requests, book support calls, escalate anything unresolved",
     "desc": "Book the extra support calls identified in the session and pass unresolved concerns to the right team member.",
     "txt": "1 day after", "owner": "Member Support Team", "when": {"k": "after", "d": 1}, "after": ["AT07"],
     "src": "A-Team Process Workflow · 7 Post-session follow-up"},
    {"id": "AT11", "t": "Contact members who missed their session",
     "desc": "Check registrations against check-ins, then call the members who registered but didn't attend.",
     "txt": "1 day after", "owner": "Member Support Team", "when": {"k": "after", "d": 1},
     "src": "A-Team Process Workflow · 7 Post-session follow-up"}
   ]
  }
 ]
}$wf$::jsonb)
-- Only when the A-Team workflow isn't there yet: running this again never undoes edits made in the workflow editor.
WHERE key = 'eventref' AND NOT (value->'WF' ? 'ateam');

-- The "A-Teams" event type now uses this workflow.
UPDATE public.cc_settings
SET value = jsonb_set(value, '{ETYPES}', (
  SELECT jsonb_agg(CASE WHEN e->>'id' = 'ateam'
                        THEN e || '{"wf": "ateam", "info": "A-Team Process Workflow SOP: month set-up, before / on / after each session"}'::jsonb
                        ELSE e END ORDER BY ord)
  FROM jsonb_array_elements(value->'ETYPES') WITH ORDINALITY AS t(e, ord)))
WHERE key = 'eventref';

-- Who does each step (change any time in Events & workflows › Workflows).
INSERT INTO public.cc_step_roles (workflow, step_id, role_id)
SELECT * FROM (VALUES
  ('ateam', 'AT01', 'crm-automations'),
  ('ateam', 'AT02', 'crm-automations'),
  ('ateam', 'AT03', 'crm-automations'),
  ('ateam', 'AT04', 'crm-automations'),
  ('ateam', 'AT05', 'crm-automations'),
  ('ateam', 'AT06', 'consultant'),
  ('ateam', 'AT07', 'member-concierge'),
  ('ateam', 'AT08', 'special-projects'),
  ('ateam', 'AT09', 'member-concierge'),
  ('ateam', 'AT10', 'member-concierge'),
  ('ateam', 'AT11', 'member-concierge')
) AS v(workflow, step_id, role_id)
WHERE EXISTS (SELECT 1 FROM public.cc_roles r WHERE r.id = v.role_id)
ON CONFLICT (workflow, step_id) DO NOTHING;

-- Once a year / once a season (Repeating tasks). Each is due lead_days before its date.
INSERT INTO public.cc_recurring (id, title, description, role_id, priority, cadence, anchor, lead_days, created_by)
SELECT * FROM (VALUES
  ('ateam-annual-planning', 'A-Team annual planning: confirm this year''s schedule',
   'At the first Member Success meeting of the year: review last year''s A-Team schedule, decide whether it changes, and communicate the confirmed schedule to the teams. (A-Team Process Workflow · 1)',
   'consultant', 'normal', 'annual', DATE '2027-01-06', 0, 'A-Team SOP'),
  ('ateam-zoom-rooms', 'A-Team Zoom rooms for the year',
   'Create and configure the year''s A-Team Zoom rooms; confirm meeting IDs, passcodes and access settings; share the details with the OP Master and the Member Support Team. (A-Team Process Workflow · 2)',
   'outbound-support', 'high', 'annual', DATE '2027-01-04', 7, 'A-Team SOP'),
  ('ateam-banner-autumn', 'A-Team email banner & graphics: Autumn (March–May)',
   'Seasonal design concept, email banners and supporting graphics; give the approved assets to the OP Master. (A-Team Process Workflow · 3)',
   'graphic-designer', 'normal', 'annual', DATE '2027-03-01', 7, 'A-Team SOP'),
  ('ateam-banner-winter', 'A-Team email banner & graphics: Winter (June–August)',
   'Seasonal design concept, email banners and supporting graphics; give the approved assets to the OP Master. (A-Team Process Workflow · 3)',
   'graphic-designer', 'normal', 'annual', DATE '2027-06-01', 7, 'A-Team SOP'),
  ('ateam-banner-spring', 'A-Team email banner & graphics: Spring (September–November)',
   'Seasonal design concept, email banners and supporting graphics; give the approved assets to the OP Master. (A-Team Process Workflow · 3)',
   'graphic-designer', 'normal', 'annual', DATE '2027-09-01', 7, 'A-Team SOP'),
  ('ateam-banner-summer', 'A-Team email banner & graphics: Summer (December–February)',
   'Seasonal design concept, email banners and supporting graphics; give the approved assets to the OP Master. (A-Team Process Workflow · 3)',
   'graphic-designer', 'normal', 'annual', DATE '2027-12-01', 7, 'A-Team SOP')
) AS v(id, title, description, role_id, priority, cadence, anchor, lead_days, created_by)
WHERE EXISTS (SELECT 1 FROM public.cc_roles r WHERE r.id = v.role_id)
ON CONFLICT (id) DO NOTHING;

COMMIT;

-- Check: expect 11 steps, all with a role, and 6 repeating tasks
SELECT (SELECT count(*) FROM public.cc_settings, jsonb_array_elements(value->'WF'->'ateam'->'stages') s,
          jsonb_array_elements(s->'steps') WHERE key = 'eventref') AS steps,
       (SELECT count(*) FROM public.cc_step_roles WHERE workflow = 'ateam') AS steps_with_a_role,
       (SELECT count(*) FROM public.cc_recurring WHERE id LIKE 'ateam-%') AS repeating_tasks;
