-- Masters Retreat workflow (from the Masters Retreat flowchart, Dec 2026).
-- 17 steps in order (pre-event, then registration). The flowchart has no timings, so each step unlocks when the one
-- before it is done and an admin sets the due dates. Adds the workflow, links the Masters Retreat event type to it,
-- and sets a default role per step (change them on the Roles page). Nothing else changes. Safe to re-run.

UPDATE public.cc_settings
SET value = jsonb_set(jsonb_set(value,
  '{WF,masters}', $wf${
 "label": "Masters Retreat",
 "type": "masters",
 "notes": [
  "The flowchart gives the order but no timings: steps unlock one after another and an admin sets each due date.",
  "Approval steps go to the General Manager; if changes are needed, they go back to the step's owner before approval is marked done."
 ],
 "stages": [
  {
   "name": "Pre-event",
   "steps": [
    {
     "id": "MR01",
     "t": "Reserve the venue",
     "txt": "date to set",
     "when": {
      "k": "tbc"
     },
     "src": "Masters Retreat flowchart · Pre-event"
    },
    {
     "id": "MR02",
     "t": "Prepare the website page",
     "txt": "date to set",
     "when": {
      "k": "tbc"
     },
     "src": "Masters Retreat flowchart · Pre-event",
     "after": [
      "MR01"
     ]
    },
    {
     "id": "MR03",
     "t": "Prepare the email and page banner, and the WhatsApp profile picture",
     "txt": "date to set",
     "when": {
      "k": "tbc"
     },
     "src": "Masters Retreat flowchart · Pre-event",
     "after": [
      "MR02"
     ]
    },
    {
     "id": "MR04",
     "t": "Prepare the registration and payment form",
     "txt": "date to set",
     "when": {
      "k": "tbc"
     },
     "src": "Masters Retreat flowchart · Pre-event",
     "after": [
      "MR03"
     ]
    },
    {
     "id": "MR05",
     "t": "Prepare the email draft (use the email template)",
     "txt": "date to set",
     "when": {
      "k": "tbc"
     },
     "src": "Masters Retreat flowchart · Pre-event",
     "after": [
      "MR04"
     ]
    },
    {
     "id": "MR06",
     "t": "Approve the event materials",
     "txt": "date to set",
     "when": {
      "k": "tbc"
     },
     "src": "Masters Retreat flowchart · Pre-event",
     "desc": "Check the website page, banners, registration and payment form, and the email draft. If anything needs changing, note the changes for the person who owns that step; once they're fixed, mark this done.",
     "after": [
      "MR05"
     ]
    }
   ]
  },
  {
   "name": "Registration",
   "steps": [
    {
     "id": "MR07",
     "t": "Set up the approved email in Ontraport",
     "txt": "date to set",
     "when": {
      "k": "tbc"
     },
     "src": "Masters Retreat flowchart · Registration",
     "after": [
      "MR06"
     ]
    },
    {
     "id": "MR08",
     "t": "Export eligible members from Ontraport to the spreadsheet (use the template)",
     "txt": "date to set",
     "when": {
      "k": "tbc"
     },
     "src": "Masters Retreat flowchart · Registration",
     "after": [
      "MR07"
     ]
    },
    {
     "id": "MR09",
     "t": "Approve the eligible members list",
     "txt": "date to set",
     "when": {
      "k": "tbc"
     },
     "src": "Masters Retreat flowchart · Registration",
     "desc": "Check the exported list of eligible members before the Ontraport group is created.",
     "after": [
      "MR08"
     ]
    },
    {
     "id": "MR10",
     "t": "Create an Ontraport group for all approved, eligible members",
     "txt": "date to set",
     "when": {
      "k": "tbc"
     },
     "src": "Masters Retreat flowchart · Registration",
     "after": [
      "MR09"
     ]
    },
    {
     "id": "MR11",
     "t": "Schedule all the approved emails in Ontraport",
     "txt": "date to set",
     "when": {
      "k": "tbc"
     },
     "src": "Masters Retreat flowchart · Registration",
     "after": [
      "MR10"
     ]
    },
    {
     "id": "MR12",
     "t": "Update the spreadsheet when necessary",
     "txt": "date to set",
     "when": {
      "k": "tbc"
     },
     "src": "Masters Retreat flowchart · Registration",
     "desc": "Keep the eligible members spreadsheet up to date while registrations come in.",
     "after": [
      "MR11"
     ]
    },
    {
     "id": "MR13",
     "t": "Monitor the registration",
     "txt": "date to set",
     "when": {
      "k": "tbc"
     },
     "src": "Masters Retreat flowchart · Registration",
     "after": [
      "MR12"
     ]
    },
    {
     "id": "MR14",
     "t": "Close registrations once the 50-room capacity is reached",
     "txt": "date to set",
     "when": {
      "k": "tbc"
     },
     "src": "Masters Retreat flowchart · Registration",
     "after": [
      "MR13"
     ]
    },
    {
     "id": "MR15",
     "t": "Import eligible registered members into the Collaroy dashboard",
     "txt": "date to set",
     "when": {
      "k": "tbc"
     },
     "src": "Masters Retreat flowchart · Registration",
     "after": [
      "MR14"
     ]
    },
    {
     "id": "MR16",
     "t": "Create a new WhatsApp group and add all registered members",
     "txt": "date to set",
     "when": {
      "k": "tbc"
     },
     "src": "Masters Retreat flowchart · Registration",
     "after": [
      "MR15"
     ]
    },
    {
     "id": "MR17",
     "t": "Add or invite all the registered members",
     "txt": "date to set",
     "when": {
      "k": "tbc"
     },
     "src": "Masters Retreat flowchart · Registration",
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
                                  THEN e || '{"wf": "masters", "info": "Masters Retreat flowchart: order of steps, no timings"}'::jsonb
                                  ELSE e END)
            FROM jsonb_array_elements(value->'ETYPES') e), '[]'::jsonb))
WHERE key = 'eventref';

-- Default roles (only where none is set yet, so changes made on the Roles page are kept)
INSERT INTO public.cc_step_roles (workflow, step_id, role_id)
SELECT v.workflow, v.step_id, v.role_id
FROM (VALUES
  ('masters', 'MR01', 'general-manager'),
  ('masters', 'MR02', 'tech-infrastructure'),
  ('masters', 'MR03', 'graphic-designer'),
  ('masters', 'MR04', 'crm-automations'),
  ('masters', 'MR05', 'member-comms'),
  ('masters', 'MR06', 'general-manager'),
  ('masters', 'MR07', 'crm-automations'),
  ('masters', 'MR08', 'crm-automations'),
  ('masters', 'MR09', 'general-manager'),
  ('masters', 'MR10', 'crm-automations'),
  ('masters', 'MR11', 'crm-automations'),
  ('masters', 'MR12', 'crm-automations'),
  ('masters', 'MR13', 'crm-automations'),
  ('masters', 'MR14', 'crm-automations'),
  ('masters', 'MR15', 'special-projects'),
  ('masters', 'MR16', 'member-concierge'),
  ('masters', 'MR17', 'member-concierge')
) AS v(workflow, step_id, role_id)
WHERE EXISTS (SELECT 1 FROM public.cc_roles r WHERE r.id = v.role_id)
ON CONFLICT (workflow, step_id) DO NOTHING;

-- Check: expect 17 steps, 17 with a role, and the event type linked
SELECT (SELECT count(*) FROM jsonb_array_elements(value->'WF'->'masters'->'stages') s, jsonb_array_elements(s->'steps')) AS steps,
       (SELECT count(*) FROM public.cc_step_roles WHERE workflow = 'masters') AS steps_with_a_role,
       (SELECT e->>'wf' FROM jsonb_array_elements(value->'ETYPES') e WHERE e->>'id' = 'masters') AS event_type_uses
FROM public.cc_settings WHERE key = 'eventref';
