-- Roles and step owners updated to the new job descriptions (compiled JDs, v1.0 draft, 4 Dec 2026).
--   A. Three roles renamed to their job titles (role ids unchanged, so step owners stay linked).
--   B. Everyone's job title in the app set to their job description title (location kept).
--   C. Owners for the steps that had none: NZ Sales Tour (5) and Balesin / International Conference (18 each).
--   D. Five Facebook-group steps move to Member Communications; four registration-form steps move to
--      Development & Automation.
-- Applies to events approved from now on; tasks already created keep their owners.
-- Run once in Supabase → SQL Editor, after the workflow seeds. Safe to run again.

BEGIN;

-- A. Role titles
UPDATE public.cc_roles SET title = 'Development & Automation Specialist' WHERE id = 'special-projects';
UPDATE public.cc_roles SET title = 'Web & Infrastructure Developer' WHERE id = 'tech-infrastructure';
UPDATE public.cc_roles SET title = 'Multimedia Coordinator & Photographer' WHERE id = 'content-coordinator';

-- B. Job titles (keeps the location in brackets, e.g. "(Dumaguete)")
UPDATE public.cc_people p
SET role_title = v.title || coalesce(' (' || substring(p.role_title FROM '\(([^()]*)\)\s*$') || ')', '')
FROM (VALUES
  ('Albert Adalid', 'Graphic Designer'),
  ('Ali Cabalhin', 'Accounts & Operations Support Officer'),
  ('Belle Dagooc', 'Management Assistant'),
  ('Finn Beaumont', 'Studio & Events Coordinator'),
  ('Florence Nonato', '1Brain Support & Systems Champion'),
  ('Irvin Garcia', 'Web & Infrastructure Developer'),
  ('Jeffrey Alipio', 'Video Editor'),
  ('Jerson Putis Jr.', 'Development & Automation Specialist'),
  ('Joshua Taylor', 'General Manager'),
  ('Joy Torres', 'Executive Assistant to the General Manager'),
  ('Kevin Chris Durango', 'CRM & Automations Champion'),
  ('Luke Taylor', 'Business Blueprint Consultant'),
  ('Rodney Owen', 'Business Blueprint Consultant'),
  ('Lyn Ybanez', 'Member Communications Officer'),
  ('Monica Villarias', 'Team Leader & Project Manager'),
  ('Ryly Pontino', 'Multimedia Coordinator & Photographer'),
  ('Trisha Sia', 'Member Concierge'),
  ('Wayne Maxilom', 'Outbound Connections & Support Officer')
) AS v(name, title)
WHERE p.name = v.name;

-- C + D. Step owners (only for steps that exist in the workflows on this project)
WITH wanted(workflow, step_id, role_id) AS (VALUES
  -- NZ Sales Tour
  ('nztour', 'NZT07', 'tech-infrastructure'),   -- Campaign setup
  ('nztour', 'NZT11', 'tech-infrastructure'),   -- Landing page live, notify BBNZ
  ('nztour', 'NZT14', 'crm-automations'),       -- Load promo emails in Ontraport
  ('nztour', 'NZTP4', 'crm-automations'),       -- Attendee gift automation
  ('nztour', 'NZTP5', 'crm-automations'),       -- Thank-you emails & tags
  -- Balesin and International Conference: traveller admin (Management Assistant)
  ('balesin', 'BAL01', 'management-assistant'), ('intlconf', 'BAL01', 'management-assistant'),
  ('balesin', 'BAL02', 'management-assistant'), ('intlconf', 'BAL02', 'management-assistant'),
  ('balesin', 'BAL03', 'management-assistant'), ('intlconf', 'BAL03', 'management-assistant'),
  ('balesin', 'BAL04', 'management-assistant'), ('intlconf', 'BAL04', 'management-assistant'),
  ('balesin', 'BAL05', 'management-assistant'), ('intlconf', 'BAL05', 'management-assistant'),
  ('balesin', 'BAL16', 'management-assistant'), ('intlconf', 'BAL16', 'management-assistant'),
  ('balesin', 'BAL17', 'management-assistant'), ('intlconf', 'BAL17', 'management-assistant'),
  ('balesin', 'BAL18', 'management-assistant'), ('intlconf', 'BAL18', 'management-assistant'),
  ('balesin', 'BAL23', 'management-assistant'), ('intlconf', 'BAL23', 'management-assistant'),
  ('balesin', 'BAL28', 'management-assistant'), ('intlconf', 'BAL28', 'management-assistant'),
  -- Balesin and International Conference: trip logistics (Team Leader)
  ('balesin', 'BAL19', 'team-leader'), ('intlconf', 'BAL19', 'team-leader'),
  ('balesin', 'BAL20', 'team-leader'), ('intlconf', 'BAL20', 'team-leader'),
  ('balesin', 'BAL21', 'team-leader'), ('intlconf', 'BAL21', 'team-leader'),
  ('balesin', 'BAL22', 'team-leader'), ('intlconf', 'BAL22', 'team-leader'),
  ('balesin', 'BAL25', 'team-leader'), ('intlconf', 'BAL25', 'team-leader'),
  ('balesin', 'BAL26', 'team-leader'), ('intlconf', 'BAL26', 'team-leader'),
  ('balesin', 'BAL27', 'team-leader'), ('intlconf', 'BAL27', 'team-leader'),
  ('balesin', 'BAL29', 'team-leader'), ('intlconf', 'BAL29', 'team-leader'),
  -- Members Facebook group → Member Communications Officer
  ('dd', 'DD15', 'member-comms'), ('ortd', 'OR15', 'member-comms'), ('wbs', 'WB15', 'member-comms'),
  ('wle', 'WL16', 'member-comms'), ('wle', 'WL08', 'member-comms'),
  -- Registration forms → Development & Automation Specialist
  ('dd', 'DD03', 'special-projects'), ('ortd', 'OR03', 'special-projects'), ('wbs', 'WB03', 'special-projects'),
  ('masters', 'MR04', 'special-projects')
),
steps AS (
  SELECT w.key AS workflow, st->>'id' AS step_id
  FROM public.cc_settings c, jsonb_each(c.value->'WF') w,
       jsonb_array_elements(w.value->'stages') sg, jsonb_array_elements(sg->'steps') st
  WHERE c.key = 'eventref'
)
INSERT INTO public.cc_step_roles (workflow, step_id, role_id)
SELECT x.workflow, x.step_id, x.role_id
FROM wanted x
JOIN steps s USING (workflow, step_id)
WHERE EXISTS (SELECT 1 FROM public.cc_roles r WHERE r.id = x.role_id)
ON CONFLICT (workflow, step_id) DO UPDATE SET role_id = EXCLUDED.role_id;

COMMIT;
