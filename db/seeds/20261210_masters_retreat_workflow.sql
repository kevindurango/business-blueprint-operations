-- Masters Retreat workflow (from the "Master Retreat – Flow Chart", Dec 2026).
-- 17 steps: pre-event, then after approval. Owners and timings come from the chart ("Accounts" is the Accounts &
-- Operations Support Officer, "Copywriter" the Member Communications Officer, "CRM" the CRM & Automations Champion).
-- Approvals (steps 6 and 9) go to the General Manager. Reserving the venue (Q4 of the year before) is a date to confirm.
-- Ongoing steps ("until lead up date") are due on the retreat's start date and open once step 11 is done (~60 days out).
-- Links the Masters Retreat event type to this workflow. Nothing else changes. Safe to re-run.

UPDATE public.cc_settings
SET value = jsonb_set(jsonb_set(value,
  '{WF,masters}', $wf${
 "label": "Masters Retreat",
 "type": "masters",
 "notes": [
  "Timings and owners from the Masters Retreat flow chart. Reserving the venue (Q4 of the year before) is a date to confirm.",
  "Approval steps go to the General Manager; if changes are needed, they go back to the step's owner before approval is marked done.",
  "Ongoing steps (spreadsheet, monitoring, closing registrations, Collaroy, inviting members) are due on the retreat's start date and open once the approved emails are scheduled (about 60 days out)."
 ],
 "stages": [
  {
   "name": "Pre-event",
   "steps": [
    {
     "id": "MR01",
     "t": "Reserve the venue",
     "txt": "Q4 of the year before",
     "when": {
      "k": "q4prev"
     },
     "src": "Masters Retreat flowchart · Pre-event"
    },
    {
     "id": "MR02",
     "t": "Prepare the website page",
     "txt": "90 days out",
     "when": {
      "k": "before",
      "d": 90
     },
     "src": "Masters Retreat flowchart · Pre-event",
     "after": [
      "MR01"
     ]
    },
    {
     "id": "MR03",
     "t": "Prepare the email and page banner, and the WhatsApp profile picture (graphic assets)",
     "txt": "90 days out",
     "when": {
      "k": "before",
      "d": 90
     },
     "src": "Masters Retreat flowchart · Pre-event",
     "after": [
      "MR02"
     ]
    },
    {
     "id": "MR04",
     "t": "Prepare the registration and payment form",
     "txt": "90 days out",
     "when": {
      "k": "before",
      "d": 90
     },
     "src": "Masters Retreat flowchart · Pre-event",
     "after": [
      "MR03"
     ]
    },
    {
     "id": "MR05",
     "t": "Prepare the email draft (use the email template)",
     "txt": "90 days out",
     "when": {
      "k": "before",
      "d": 90
     },
     "src": "Masters Retreat flowchart · Pre-event",
     "desc": "Copywriter step.",
     "after": [
      "MR04"
     ]
    },
    {
     "id": "MR06",
     "t": "Approve the event materials",
     "txt": "90 days out",
     "when": {
      "k": "before",
      "d": 90
     },
     "src": "Masters Retreat flowchart · Pre-event",
     "desc": "Check the website page, graphic assets, registration and payment form, and the email draft. If anything needs changing, note the changes for the person who owns that step; once they're fixed, mark this done.",
     "after": [
      "MR05"
     ]
    }
   ]
  },
  {
   "name": "After approval",
   "steps": [
    {
     "id": "MR07",
     "t": "Set up the approved email in Ontraport",
     "txt": "90 days out",
     "when": {
      "k": "before",
      "d": 90
     },
     "src": "Masters Retreat flowchart · After approval",
     "after": [
      "MR06"
     ]
    },
    {
     "id": "MR08",
     "t": "Export the eligible members from Ontraport to the spreadsheet (use the template)",
     "txt": "90 days out",
     "when": {
      "k": "before",
      "d": 90
     },
     "src": "Masters Retreat flowchart · After approval",
     "after": [
      "MR07"
     ]
    },
    {
     "id": "MR09",
     "t": "Approve the eligible members list",
     "txt": "90 days out",
     "when": {
      "k": "before",
      "d": 90
     },
     "src": "Masters Retreat flowchart · After approval",
     "desc": "Check the exported list of eligible members before the Ontraport group is created.",
     "after": [
      "MR08"
     ]
    },
    {
     "id": "MR10",
     "t": "Create an Ontraport group for all approved, eligible members",
     "txt": "90 days out",
     "when": {
      "k": "before",
      "d": 90
     },
     "src": "Masters Retreat flowchart · After approval",
     "after": [
      "MR09"
     ]
    },
    {
     "id": "MR11",
     "t": "Schedule all the approved emails in Ontraport",
     "txt": "60 days out",
     "when": {
      "k": "before",
      "d": 60
     },
     "src": "Masters Retreat flowchart · After approval",
     "after": [
      "MR10"
     ]
    },
    {
     "id": "MR12",
     "t": "Update the spreadsheet when necessary",
     "txt": "until the retreat",
     "when": {
      "k": "day"
     },
     "src": "Masters Retreat flowchart · After approval",
     "desc": "Ongoing until the retreat: stays on the list from when registration opens until the event.",
     "after": [
      "MR11"
     ]
    },
    {
     "id": "MR13",
     "t": "Monitor the registration",
     "txt": "until the retreat",
     "when": {
      "k": "day"
     },
     "src": "Masters Retreat flowchart · After approval",
     "desc": "Ongoing until the retreat: stays on the list from when registration opens until the event.",
     "after": [
      "MR11"
     ]
    },
    {
     "id": "MR14",
     "t": "Close registrations once the 50-room capacity is reached",
     "txt": "until the retreat",
     "when": {
      "k": "day"
     },
     "src": "Masters Retreat flowchart · After approval",
     "desc": "Ongoing until the retreat: stays on the list from when registration opens until the event.",
     "after": [
      "MR11"
     ]
    },
    {
     "id": "MR15",
     "t": "Import eligible registered members into the Collaroy dashboard",
     "txt": "until the retreat",
     "when": {
      "k": "day"
     },
     "src": "Masters Retreat flowchart · After approval",
     "desc": "Ongoing until the retreat: stays on the list from when registration opens until the event.",
     "after": [
      "MR11"
     ]
    },
    {
     "id": "MR16",
     "t": "Create a new WhatsApp group and add all registered members",
     "txt": "30 days out",
     "when": {
      "k": "before",
      "d": 30
     },
     "src": "Masters Retreat flowchart · After approval",
     "after": [
      "MR11"
     ]
    },
    {
     "id": "MR17",
     "t": "Add or invite all the registered members",
     "txt": "until the retreat",
     "when": {
      "k": "day"
     },
     "src": "Masters Retreat flowchart · After approval",
     "desc": "Ongoing until the retreat: stays on the list from when registration opens until the event.",
     "after": [
      "MR16"
     ]
    }
   ]
  }
 ]
}$wf$::jsonb),
  '{ETYPES}',
  coalesce((SELECT jsonb_agg(CASE WHEN e->>'id' = 'masters'
                                  THEN e || '{"wf": "masters", "info": "Master Retreat flow chart: owners and timings"}'::jsonb
                                  ELSE e END)
            FROM jsonb_array_elements(value->'ETYPES') e), '[]'::jsonb))
WHERE key = 'eventref';

-- Owners per step. A step's role is set if none is set yet, or replaced if it still has the default from an earlier
-- version of this file; a role someone chose on the Roles page is kept.
INSERT INTO public.cc_step_roles (workflow, step_id, role_id)
SELECT v.workflow, v.step_id, v.role_id
FROM (VALUES
  ('masters', 'MR01', 'general-manager', 'general-manager'),
  ('masters', 'MR02', 'tech-infrastructure', 'tech-infrastructure'),
  ('masters', 'MR03', 'graphic-designer', 'graphic-designer'),
  ('masters', 'MR04', 'accounts-operations', 'crm-automations'),
  ('masters', 'MR05', 'member-comms', 'member-comms'),
  ('masters', 'MR06', 'general-manager', 'general-manager'),
  ('masters', 'MR07', 'crm-automations', 'crm-automations'),
  ('masters', 'MR08', 'accounts-operations', 'crm-automations'),
  ('masters', 'MR09', 'general-manager', 'general-manager'),
  ('masters', 'MR10', 'accounts-operations', 'crm-automations'),
  ('masters', 'MR11', 'crm-automations', 'crm-automations'),
  ('masters', 'MR12', 'accounts-operations', 'crm-automations'),
  ('masters', 'MR13', 'accounts-operations', 'crm-automations'),
  ('masters', 'MR14', 'accounts-operations', 'crm-automations'),
  ('masters', 'MR15', 'accounts-operations', 'special-projects'),
  ('masters', 'MR16', 'accounts-operations', 'member-concierge'),
  ('masters', 'MR17', 'accounts-operations', 'member-concierge')
) AS v(workflow, step_id, role_id, old_default)
WHERE EXISTS (SELECT 1 FROM public.cc_roles r WHERE r.id = v.role_id)
ON CONFLICT (workflow, step_id) DO UPDATE SET role_id = excluded.role_id, updated_at = now()
WHERE cc_step_roles.role_id = (SELECT v2.old_default FROM (VALUES
  ('masters', 'MR01', 'general-manager', 'general-manager'),
  ('masters', 'MR02', 'tech-infrastructure', 'tech-infrastructure'),
  ('masters', 'MR03', 'graphic-designer', 'graphic-designer'),
  ('masters', 'MR04', 'accounts-operations', 'crm-automations'),
  ('masters', 'MR05', 'member-comms', 'member-comms'),
  ('masters', 'MR06', 'general-manager', 'general-manager'),
  ('masters', 'MR07', 'crm-automations', 'crm-automations'),
  ('masters', 'MR08', 'accounts-operations', 'crm-automations'),
  ('masters', 'MR09', 'general-manager', 'general-manager'),
  ('masters', 'MR10', 'accounts-operations', 'crm-automations'),
  ('masters', 'MR11', 'crm-automations', 'crm-automations'),
  ('masters', 'MR12', 'accounts-operations', 'crm-automations'),
  ('masters', 'MR13', 'accounts-operations', 'crm-automations'),
  ('masters', 'MR14', 'accounts-operations', 'crm-automations'),
  ('masters', 'MR15', 'accounts-operations', 'special-projects'),
  ('masters', 'MR16', 'accounts-operations', 'member-concierge'),
  ('masters', 'MR17', 'accounts-operations', 'member-concierge')
) AS v2(workflow, step_id, role_id, old_default) WHERE v2.step_id = excluded.step_id);

-- Check: expect 17 steps, 17 with a role (9 with the Accounts & Operations Support Officer), event type linked
SELECT (SELECT count(*) FROM jsonb_array_elements(value->'WF'->'masters'->'stages') s, jsonb_array_elements(s->'steps')) AS steps,
       (SELECT count(*) FROM public.cc_step_roles WHERE workflow = 'masters') AS steps_with_a_role,
       (SELECT count(*) FROM public.cc_step_roles WHERE workflow = 'masters' AND role_id = 'accounts-operations') AS accounts_steps,
       (SELECT e->>'wf' FROM jsonb_array_elements(value->'ETYPES') e WHERE e->>'id' = 'masters') AS event_type_uses
FROM public.cc_settings WHERE key = 'eventref';
