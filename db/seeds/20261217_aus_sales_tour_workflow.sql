-- AUS Sales Tour workflow, from the Tour AU flowchart (Renz). AUS sales events (in person) a few days apart form one
-- tour project, like the NZ Sales Tour: pre-tour tasks once (timed from the first city), during and after tasks per
-- city. Tier: big (waits for approval in Events › To approve). 43 steps, by role:
--   GM / EA to the GM: General Manager / Executive Assistant to the GM; Graphics: Graphic Designer; Copywriter:
--   Member Communications Officer; OP Team: CRM & Automations Champion; Photo Team and Marketing posting:
--   Multimedia Coordinator & Photographer; Member Success: Member Concierge; Tour Team: Studio & Events Coordinator;
--   Sales person and consultant calls: Business Blueprint Consultant; Accounts: Accounts & Operations Support Officer.
-- The tour's emails are one main task for the CRM & Automations Champion (copy, banners and Ontraport sequences).
-- Needs the app version that links AUS sales events to this workflow.
-- Run in Supabase → SQL Editor. Safe to run again: an existing AUS Sales Tour workflow (and its roles) is kept.

WITH wf AS (
  SELECT $wf${
 "label": "AUS Sales Tour",
 "type": "austour",
 "group": "tour",
 "notes": [
  "From the Tour AU flowchart (Renz). AUS sales events a few days apart form one tour: pre-tour tasks once, during and after tasks per city.",
  "Post-event email copy is written before the tour (in the emails main task); the send-outs happen per city."
 ],
 "stages": [
  {
   "name": "Pre-tour: lock in",
   "steps": [
    {
     "id": "AUT01",
     "t": "Lock in the tour dates and venues",
     "when": {
      "k": "first",
      "d": 120
     },
     "owner": "EA to the GM (with the GM)",
     "src": "Tour AU flowchart (Renz)"
    },
    {
     "id": "AUT02",
     "t": "Event brief locked in: content and topics",
     "when": {
      "k": "first",
      "d": 105
     },
     "owner": "General Manager (with the CEO)",
     "src": "Tour AU flowchart (Renz)",
     "after": [
      "AUT01"
     ]
    }
   ]
  },
  {
   "name": "Marketing: 90 to 30 days out",
   "steps": [
    {
     "id": "AUT03",
     "t": "Landing page graphics, logo and hero image",
     "when": {
      "k": "first",
      "d": 90
     },
     "owner": "Graphic Designer",
     "src": "Tour AU flowchart (Renz)",
     "c": "GFX"
    },
    {
     "id": "AUT04",
     "t": "Website / landing page copy",
     "when": {
      "k": "first",
      "d": 90
     },
     "owner": "Copywriter",
     "src": "Tour AU flowchart (Renz)"
    },
    {
     "id": "AUTEM",
     "t": "Emails: AUS tour emails",
     "when": {
      "k": "first",
      "d": 30
     },
     "owner": "CRM & Automations Champion",
     "src": "Tour AU flowchart (Renz)",
     "desc": "Main task for the tour's emails. Lyn writes the copy, Albert makes the banners, then Kevin sets up the sequences in Ontraport. It is done by itself once all its steps are done.",
     "c": "EML"
    },
    {
     "id": "AUT05",
     "t": "Promo email copy (3 emails a week until the tour)",
     "when": {
      "k": "first",
      "d": 90
     },
     "owner": "Copywriter",
     "src": "Tour AU flowchart (Renz)",
     "c": "EML",
     "parent": "AUTEM"
    },
    {
     "id": "AUT09",
     "t": "Promo email banners",
     "when": {
      "k": "first",
      "d": 75
     },
     "owner": "Graphic Designer",
     "src": "Tour AU flowchart (Renz)",
     "c": "GFX",
     "parent": "AUTEM"
    },
    {
     "id": "AUT06",
     "t": "Confirmation and reminder email copy",
     "when": {
      "k": "first",
      "d": 60
     },
     "owner": "Copywriter",
     "src": "Tour AU flowchart (Renz)",
     "c": "EML",
     "parent": "AUTEM"
    },
    {
     "id": "AUT10",
     "t": "Promo email sequence in Ontraport (3 a week until the tour)",
     "when": {
      "k": "first",
      "d": 60
     },
     "owner": "OP Team",
     "src": "Tour AU flowchart (Renz)",
     "after": [
      "AUT05"
     ],
     "c": "EML",
     "parent": "AUTEM"
    },
    {
     "id": "AUT07",
     "t": "Member meetup email copy",
     "when": {
      "k": "first",
      "d": 45
     },
     "owner": "Copywriter",
     "src": "Tour AU flowchart (Renz)",
     "c": "EML",
     "parent": "AUTEM"
    },
    {
     "id": "AUT11",
     "t": "Registration sequence in Ontraport",
     "when": {
      "k": "first",
      "d": 45
     },
     "owner": "OP Team",
     "src": "Tour AU flowchart (Renz)",
     "c": "EML",
     "parent": "AUTEM"
    },
    {
     "id": "AUT08",
     "t": "Post-event and no-show email copy",
     "when": {
      "k": "first",
      "d": 30
     },
     "owner": "Copywriter",
     "src": "Tour AU flowchart (Renz)",
     "c": "EML",
     "parent": "AUTEM"
    },
    {
     "id": "AUT12",
     "t": "Registration form copy",
     "when": {
      "k": "first",
      "d": 60
     },
     "owner": "Copywriter",
     "src": "Tour AU flowchart (Renz)"
    },
    {
     "id": "AUT13",
     "t": "Videos for ads and social",
     "when": {
      "k": "first",
      "d": 45
     },
     "owner": "Photo Team",
     "src": "Tour AU flowchart (Renz)"
    },
    {
     "id": "AUT14",
     "t": "Gifts for attendees and testimonials",
     "when": {
      "k": "first",
      "d": 45
     },
     "owner": "Management Assistant",
     "src": "Tour AU flowchart (Renz)"
    }
   ]
  },
  {
   "name": "Member success: before the tour",
   "steps": [
    {
     "id": "AUT15",
     "t": "App folder",
     "when": {
      "k": "first",
      "d": 30
     },
     "owner": "Member Success",
     "src": "Tour AU flowchart (Renz)"
    },
    {
     "id": "AUT16",
     "t": "Tour sheet",
     "when": {
      "k": "first",
      "d": 30
     },
     "owner": "Member Success",
     "src": "Tour AU flowchart (Renz)"
    },
    {
     "id": "AUT17",
     "t": "Sales sheet",
     "when": {
      "k": "first",
      "d": 30
     },
     "owner": "Member Success",
     "src": "Tour AU flowchart (Renz)"
    },
    {
     "id": "AUT18",
     "t": "Confirmation calls",
     "when": {
      "k": "first",
      "d": 14
     },
     "owner": "Member Success",
     "src": "Tour AU flowchart (Renz)"
    }
   ]
  },
  {
   "name": "Tour team: logistics",
   "steps": [
    {
     "id": "AUT19",
     "t": "Rental car",
     "when": {
      "k": "first",
      "d": 90
     },
     "owner": "Tour Team",
     "src": "Tour AU flowchart (Renz)"
    },
    {
     "id": "AUT20",
     "t": "Flights and accommodation",
     "when": {
      "k": "first",
      "d": 90
     },
     "owner": "Tour Team",
     "src": "Tour AU flowchart (Renz)"
    },
    {
     "id": "AUT21",
     "t": "Car parking",
     "when": {
      "k": "first",
      "d": 45
     },
     "owner": "Tour Team",
     "src": "Tour AU flowchart (Renz)"
    },
    {
     "id": "AUT22",
     "t": "Banners",
     "when": {
      "k": "first",
      "d": 45
     },
     "owner": "Tour Team",
     "src": "Tour AU flowchart (Renz)"
    },
    {
     "id": "AUT23",
     "t": "Handouts: app form, calendar, signage, QR codes",
     "when": {
      "k": "first",
      "d": 45
     },
     "owner": "Tour Team",
     "src": "Tour AU flowchart (Renz)"
    },
    {
     "id": "AUT24",
     "t": "In-person member meetups",
     "when": {
      "k": "first",
      "d": 45
     },
     "owner": "Tour Team",
     "src": "Tour AU flowchart (Renz)"
    },
    {
     "id": "AUT25",
     "t": "Event box",
     "when": {
      "k": "first",
      "d": 45
     },
     "owner": "Tour Team",
     "src": "Tour AU flowchart (Renz)"
    },
    {
     "id": "AUT26",
     "t": "AV (audio/visual)",
     "when": {
      "k": "first",
      "d": 30
     },
     "owner": "Tour Team",
     "src": "Tour AU flowchart (Renz)"
    }
   ]
  },
  {
   "name": "Each city: during the event",
   "scope": "session",
   "steps": [
    {
     "id": "AUT27",
     "t": "Event task checklist",
     "when": {
      "k": "day"
     },
     "owner": "Tour Team",
     "src": "Tour AU flowchart (Renz)"
    },
    {
     "id": "AUT28",
     "t": "Support: monitor emails and social media",
     "when": {
      "k": "day"
     },
     "owner": "Support",
     "src": "Tour AU flowchart (Renz)"
    },
    {
     "id": "AUT29",
     "t": "Update the sales sheet",
     "when": {
      "k": "day"
     },
     "owner": "EA to the GM",
     "src": "Tour AU flowchart (Renz)"
    },
    {
     "id": "AUT30",
     "t": "Real-time social posting",
     "when": {
      "k": "day"
     },
     "owner": "Marketing",
     "src": "Tour AU flowchart (Renz)"
    }
   ]
  },
  {
   "name": "Each city: after the event",
   "scope": "session",
   "steps": [
    {
     "id": "AUT31",
     "t": "Post-event email send-out",
     "when": {
      "k": "after",
      "d": 1
     },
     "owner": "OP Team",
     "src": "Tour AU flowchart (Renz)",
     "c": "EML"
    },
    {
     "id": "AUT32",
     "t": "No-show email send-out",
     "when": {
      "k": "after",
      "d": 1
     },
     "owner": "OP Team",
     "src": "Tour AU flowchart (Renz)",
     "c": "EML"
    },
    {
     "id": "AUT33",
     "t": "Gifts and testimonials",
     "when": {
      "k": "after",
      "d": 1
     },
     "owner": "OP Team",
     "src": "Tour AU flowchart (Renz)"
    },
    {
     "id": "AUT34",
     "t": "Post-event email sequence: gifts (1 day out), promo and booking link (3 and 5 days out)",
     "when": {
      "k": "after",
      "d": 1
     },
     "owner": "OP Team",
     "src": "Tour AU flowchart (Renz)",
     "desc": "Booked: consultation. Not booked: Ontraport sales funnel (nurture).",
     "c": "EML"
    },
    {
     "id": "AUT35",
     "t": "Save the event files to Google Drive",
     "when": {
      "k": "after",
      "d": 2
     },
     "owner": "Marketing",
     "src": "Tour AU flowchart (Renz)"
    },
    {
     "id": "AUT36",
     "t": "Post-tour sales calls (app forms)",
     "when": {
      "k": "after",
      "d": 3
     },
     "owner": "Sales person",
     "src": "Tour AU flowchart (Renz)",
     "desc": "Pending app forms: sales funnel."
    },
    {
     "id": "AUT37",
     "t": "Post-tour support calls",
     "when": {
      "k": "after",
      "d": 3
     },
     "owner": "Member Success",
     "src": "Tour AU flowchart (Renz)"
    },
    {
     "id": "AUT38",
     "t": "Consultations for booked members",
     "when": {
      "k": "after",
      "d": 5
     },
     "owner": "Consultant",
     "src": "Tour AU flowchart (Renz)",
     "desc": "Proceeding: app form and payment. Not proceeding: nurture."
    },
    {
     "id": "AUT39",
     "t": "Payments: follow up unpaid members",
     "when": {
      "k": "after",
      "d": 7
     },
     "owner": "Accounts",
     "src": "Tour AU flowchart (Renz)"
    },
    {
     "id": "AUT40",
     "t": "Activate member credentials for paid members",
     "when": {
      "k": "after",
      "d": 7
     },
     "owner": "Member Success",
     "src": "Tour AU flowchart (Renz)",
     "desc": "Then Fast Track."
    },
    {
     "id": "AUT41",
     "t": "Welcome call",
     "when": {
      "k": "after",
      "d": 10
     },
     "owner": "Member Success",
     "src": "Tour AU flowchart (Renz)",
     "desc": "Ask them to book their FSSC."
    },
    {
     "id": "AUT42",
     "t": "Consultant call (once the FSSC is booked)",
     "when": {
      "k": "after",
      "d": 14
     },
     "owner": "Consultant",
     "src": "Tour AU flowchart (Renz)"
    }
   ]
  }
 ]
}$wf$::jsonb AS v
),
saved AS (
  UPDATE public.cc_settings s
  SET value = jsonb_set(s.value, '{WF,austour}', (SELECT v FROM wf) || '{"rev": 1}'::jsonb), updated_at = now()
  WHERE s.key = 'eventref' AND NOT (s.value->'WF' ? 'austour')
  RETURNING 1
),
history AS (
  INSERT INTO public.cc_workflow_history (workflow, action, summary, previous, value, by_label)
  SELECT 'austour', 'create', 'AUS Sales Tour, from the Tour AU flowchart', NULL, (SELECT v FROM wf) || '{"rev": 1}'::jsonb,
         'Command Centre'
  FROM saved
  RETURNING 1
)
SELECT 'AUS Sales Tour workflow' AS item, CASE WHEN EXISTS (SELECT 1 FROM saved) THEN 'added' ELSE 'already there' END AS result;

-- The event type: AUS sales events use this workflow (big event).
UPDATE public.cc_settings s
SET value = jsonb_set(s.value, '{ETYPES}', (s.value->'ETYPES') || jsonb_build_array(jsonb_build_object(
      'id', 'austour', 'label', 'AUS Sales Tour', 'tier', 'big', 'wf', 'austour',
      'info', 'Tour AU flowchart (Renz). In-person AUS sales events a few days apart form one tour.'))),
    updated_at = now()
WHERE s.key = 'eventref'
  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(s.value->'ETYPES') e WHERE e->>'id' = 'austour');

-- Who does each step (kept if an admin changed it since).
INSERT INTO public.cc_step_roles (workflow, step_id, role_id)
SELECT 'austour', v.s, v.r FROM (VALUES
    ('AUT01', 'executive-assistant'),
    ('AUT02', 'general-manager'),
    ('AUT03', 'graphic-designer'),
    ('AUT04', 'member-comms'),
    ('AUTEM', 'crm-automations'),
    ('AUT05', 'member-comms'),
    ('AUT09', 'graphic-designer'),
    ('AUT06', 'member-comms'),
    ('AUT10', 'crm-automations'),
    ('AUT07', 'member-comms'),
    ('AUT11', 'crm-automations'),
    ('AUT08', 'member-comms'),
    ('AUT12', 'member-comms'),
    ('AUT13', 'content-coordinator'),
    ('AUT14', 'management-assistant'),
    ('AUT15', 'member-concierge'),
    ('AUT16', 'member-concierge'),
    ('AUT17', 'member-concierge'),
    ('AUT18', 'member-concierge'),
    ('AUT19', 'studio-events'),
    ('AUT20', 'studio-events'),
    ('AUT21', 'studio-events'),
    ('AUT22', 'studio-events'),
    ('AUT23', 'studio-events'),
    ('AUT24', 'studio-events'),
    ('AUT25', 'studio-events'),
    ('AUT26', 'studio-events'),
    ('AUT27', 'studio-events'),
    ('AUT28', 'member-comms'),
    ('AUT29', 'executive-assistant'),
    ('AUT30', 'content-coordinator'),
    ('AUT31', 'crm-automations'),
    ('AUT32', 'crm-automations'),
    ('AUT33', 'crm-automations'),
    ('AUT34', 'crm-automations'),
    ('AUT35', 'content-coordinator'),
    ('AUT36', 'consultant'),
    ('AUT37', 'member-concierge'),
    ('AUT38', 'consultant'),
    ('AUT39', 'accounts-operations'),
    ('AUT40', 'member-concierge'),
    ('AUT41', 'member-concierge'),
    ('AUT42', 'consultant')) v(s, r)
WHERE EXISTS (SELECT 1 FROM public.cc_roles WHERE id = v.r)
ON CONFLICT (workflow, step_id) DO NOTHING;
