-- New event workflows (Dec 2026 flowcharts): Weekly Live Events (Marketing Monday & Fun with AI Friday),
-- Dale Direct and Balesin. Adds the workflows and event types to the Command Centre's event reference, and the
-- default role for each step (change them any time on the Roles page). Nothing else changes. Safe to re-run.

UPDATE public.cc_settings
SET value = jsonb_set(jsonb_set(jsonb_set(jsonb_set(value,
  '{WF,wle}', $wf${
 "label": "Weekly Live Events (monthly)",
 "type": "wle",
 "monthly": true,
 "notes": [
  "Marketing Monday and Fun with AI Friday: one project per month for each, with month set-up once and session steps for every session.",
  "3-stream recording: studio Ecamm (primary), Zoom Master local (backup 1), Zoom Assist local (backup 2)."
 ],
 "stages": [
  {
   "name": "1 month before",
   "scope": "month",
   "steps": [
    {
     "id": "WL01",
     "t": "Include this month's sessions in the Monthly Members Update",
     "txt": "1 month before",
     "owner": "CRM Coordinator",
     "when": {
      "k": "first",
      "d": 30
     },
     "src": "Weekly Live Events flowchart (Marketing Monday & Fun with AI Friday) · Phase 1"
    }
   ]
  },
  {
   "name": "2 weeks before",
   "scope": "month",
   "steps": [
    {
     "id": "WL02",
     "t": "Schedule & create Zoom meetings for the month's sessions",
     "txt": "2 weeks before",
     "owner": "Digital Coordinator",
     "when": {
      "k": "first",
      "d": 14
     },
     "src": "Weekly Live Events flowchart (Marketing Monday & Fun with AI Friday) · Phase 2"
    },
    {
     "id": "WL03",
     "t": "Double-check the Zoom meetings and confirm all settings",
     "txt": "2 weeks before",
     "owner": "Zoom Master",
     "when": {
      "k": "first",
      "d": 14
     },
     "src": "Weekly Live Events flowchart (Marketing Monday & Fun with AI Friday) · Phase 2",
     "after": [
      "WL02"
     ]
    },
    {
     "id": "WL04",
     "t": "Set up automated reminder emails with the confirmed Zoom links",
     "txt": "2 weeks before",
     "owner": "CRM Coordinator",
     "when": {
      "k": "first",
      "d": 14
     },
     "src": "Weekly Live Events flowchart (Marketing Monday & Fun with AI Friday) · Phase 2",
     "after": [
      "WL03"
     ]
    },
    {
     "id": "WL05",
     "t": "Create event graphics or update existing templates",
     "txt": "2 weeks before",
     "owner": "Graphics Designer",
     "when": {
      "k": "first",
      "d": 14
     },
     "src": "Weekly Live Events flowchart (Marketing Monday & Fun with AI Friday) · Phase 2"
    },
    {
     "id": "WL06",
     "t": "Update the Members website event landing pages (details & visuals)",
     "txt": "2 weeks before",
     "owner": "Website Coordinator",
     "when": {
      "k": "first",
      "d": 14
     },
     "src": "Weekly Live Events flowchart (Marketing Monday & Fun with AI Friday) · Phase 2",
     "after": [
      "WL05"
     ]
    },
    {
     "id": "WL07",
     "t": "Confirm the sessions are in the Members Calendar (create entries if needed)",
     "txt": "2 weeks before",
     "owner": "Member Support",
     "when": {
      "k": "first",
      "d": 14
     },
     "src": "Weekly Live Events flowchart (Marketing Monday & Fun with AI Friday) · Phase 2",
     "after": [
      "WL06"
     ]
    }
   ]
  },
  {
   "name": "24–48 hours before",
   "scope": "session",
   "steps": [
    {
     "id": "WL08",
     "t": "Post the event announcement in the Members Facebook Group",
     "txt": "2 days before",
     "owner": "Member Support",
     "when": {
      "k": "before",
      "d": 2
     },
     "src": "Weekly Live Events flowchart (Marketing Monday & Fun with AI Friday) · Phase 3"
    },
    {
     "id": "WL09",
     "t": "Send the scheduled reminder emails to members",
     "txt": "day before",
     "owner": "CRM Coordinator",
     "when": {
      "k": "before",
      "d": 1
     },
     "src": "Weekly Live Events flowchart (Marketing Monday & Fun with AI Friday) · Phase 3"
    },
    {
     "id": "WL10",
     "t": "End of shift: update the Zoom Waiting Room (graphic/video & text)",
     "txt": "day before",
     "owner": "Zoom Master",
     "when": {
      "k": "before",
      "d": 1
     },
     "src": "Weekly Live Events flowchart (Marketing Monday & Fun with AI Friday) · Phase 3"
    }
   ]
  },
  {
   "name": "On the day",
   "scope": "session",
   "steps": [
    {
     "id": "WL11",
     "t": "30 mins before: load the project in OnTime and start it",
     "txt": "on the day",
     "owner": "Studio Coordinator",
     "when": {
      "k": "day"
     },
     "src": "Weekly Live Events flowchart (Marketing Monday & Fun with AI Friday) · Phase 4"
    },
    {
     "id": "WL12",
     "t": "Start Zoom from the host's account (backup: Zoom Master virtually)",
     "txt": "on the day",
     "owner": "Studio Coordinator",
     "when": {
      "k": "day"
     },
     "src": "Weekly Live Events flowchart (Marketing Monday & Fun with AI Friday) · Phase 4",
     "after": [
      "WL11"
     ]
    },
    {
     "id": "WL13",
     "t": "Start local recording and check the studio is recording too",
     "txt": "on the day",
     "owner": "Zoom Master",
     "when": {
      "k": "day"
     },
     "src": "Weekly Live Events flowchart (Marketing Monday & Fun with AI Friday) · Phase 4",
     "after": [
      "WL12"
     ]
    },
    {
     "id": "WL14",
     "t": "Start the secondary backup recording (local)",
     "txt": "on the day",
     "owner": "Zoom Assist",
     "when": {
      "k": "day"
     },
     "src": "Weekly Live Events flowchart (Marketing Monday & Fun with AI Friday) · Phase 4"
    },
    {
     "id": "WL15",
     "t": "Tech check: audio, visuals & slides with studio, host & speaker; get chat links & polls",
     "txt": "on the day",
     "owner": "Zoom Master",
     "when": {
      "k": "day"
     },
     "src": "Weekly Live Events flowchart (Marketing Monday & Fun with AI Friday) · Phase 4"
    },
    {
     "id": "WL16",
     "t": "Monitor the support email and Facebook Group for member questions",
     "txt": "on the day",
     "owner": "Member Support",
     "when": {
      "k": "day"
     },
     "src": "Weekly Live Events flowchart (Marketing Monday & Fun with AI Friday) · Phase 4"
    },
    {
     "id": "WL17",
     "t": "Support the chat (links, insights, tips); pull key quotes for Graphics & Video",
     "txt": "on the day",
     "owner": "Zoom Master",
     "when": {
      "k": "day"
     },
     "src": "Weekly Live Events flowchart (Marketing Monday & Fun with AI Friday) · Phase 5"
    },
    {
     "id": "WL18",
     "t": "Start social media content edits once notes arrive",
     "txt": "on the day",
     "owner": "Graphics & Video Team",
     "when": {
      "k": "day"
     },
     "src": "Weekly Live Events flowchart (Marketing Monday & Fun with AI Friday) · Phase 5",
     "after": [
      "WL17"
     ]
    },
    {
     "id": "WL19",
     "t": "End the Zoom room when the session finishes",
     "txt": "on the day",
     "owner": "Studio Coordinator",
     "when": {
      "k": "day"
     },
     "src": "Weekly Live Events flowchart (Marketing Monday & Fun with AI Friday) · Phase 5"
    }
   ]
  },
  {
   "name": "Right after (same day)",
   "scope": "session",
   "steps": [
    {
     "id": "WL20",
     "t": "Convert the Ecamm recording and upload it to the server",
     "txt": "same day",
     "owner": "Studio Coordinator",
     "when": {
      "k": "day"
     },
     "src": "Weekly Live Events flowchart (Marketing Monday & Fun with AI Friday) · Phase 6",
     "after": [
      "WL19"
     ]
    },
    {
     "id": "WL21",
     "t": "Upload the backup recording to GDrive and notify the chat",
     "txt": "same day",
     "owner": "Zoom Master",
     "when": {
      "k": "day"
     },
     "src": "Weekly Live Events flowchart (Marketing Monday & Fun with AI Friday) · Phase 6"
    },
    {
     "id": "WL22",
     "t": "Upload the secondary backup to GDrive and notify the Zoom Master",
     "txt": "same day",
     "owner": "Zoom Assist",
     "when": {
      "k": "day"
     },
     "src": "Weekly Live Events flowchart (Marketing Monday & Fun with AI Friday) · Phase 6"
    }
   ]
  },
  {
   "name": "24–48 hours after",
   "scope": "session",
   "steps": [
    {
     "id": "WL23",
     "t": "Edit/cut the recording and notify the team",
     "txt": "day after",
     "owner": "Video Editor",
     "when": {
      "k": "after",
      "d": 1
     },
     "src": "Weekly Live Events flowchart (Marketing Monday & Fun with AI Friday) · Phase 7"
    },
    {
     "id": "WL24",
     "t": "Publish the recording to the Members page/portal",
     "txt": "2 days after",
     "owner": "Website Coordinator",
     "when": {
      "k": "after",
      "d": 2
     },
     "src": "Weekly Live Events flowchart (Marketing Monday & Fun with AI Friday) · Phase 7",
     "after": [
      "WL23"
     ]
    }
   ]
  }
 ]
}$wf$::jsonb),
  '{WF,dale}', $wf${
 "label": "Dale Direct (monthly)",
 "type": "dale",
 "monthly": true,
 "notes": [
  "One project per month; every Dale Direct session gets the same on-the-day steps, done in order."
 ],
 "stages": [
  {
   "name": "Each session",
   "scope": "session",
   "steps": [
    {
     "id": "DDR1",
     "t": "Remind Dale he has Dale Direct today",
     "txt": "on the day",
     "owner": "Dale's EA",
     "when": {
      "k": "day"
     },
     "src": "Dale Direct flowchart"
    },
    {
     "id": "DDR2",
     "t": "5 minutes before, remind Dale again",
     "txt": "on the day",
     "owner": "Dale's EA",
     "when": {
      "k": "day"
     },
     "src": "Dale Direct flowchart",
     "after": [
      "DDR1"
     ]
    },
    {
     "id": "DDR3",
     "t": "In the Zoom, turn camera and mic off",
     "txt": "on the day",
     "owner": "Dale's EA",
     "when": {
      "k": "day"
     },
     "src": "Dale Direct flowchart",
     "after": [
      "DDR2"
     ]
    },
    {
     "id": "DDR4",
     "t": "Take notes during the session",
     "txt": "on the day",
     "owner": "Dale's EA",
     "when": {
      "k": "day"
     },
     "src": "Dale Direct flowchart",
     "after": [
      "DDR3"
     ]
    },
    {
     "id": "DDR5",
     "t": "If Dale mentions a speaker or presentation, find it on the members' website",
     "txt": "on the day",
     "owner": "Dale's EA",
     "when": {
      "k": "day"
     },
     "src": "Dale Direct flowchart",
     "after": [
      "DDR4"
     ]
    },
    {
     "id": "DDR6",
     "t": "Put the link in the chat",
     "txt": "on the day",
     "owner": "Dale's EA",
     "when": {
      "k": "day"
     },
     "src": "Dale Direct flowchart",
     "after": [
      "DDR5"
     ]
    }
   ]
  }
 ]
}$wf$::jsonb),
  '{WF,balesin}', $wf${
 "label": "Balesin",
 "type": "balesin",
 "notes": [
  "The flowchart gives the order but no timings: steps unlock one after another and an admin sets each due date."
 ],
 "stages": [
  {
   "name": "Registration and bookings",
   "steps": [
    {
     "id": "BAL01",
     "t": "Receive the member's registration",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Registration and bookings"
    },
    {
     "id": "BAL02",
     "t": "Check the member has paid the deposit",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Registration and bookings",
     "after": [
      "BAL01"
     ]
    },
    {
     "id": "BAL03",
     "t": "Record traveller details in the Accounts sheet",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Registration and bookings",
     "after": [
      "BAL02"
     ]
    },
    {
     "id": "BAL04",
     "t": "Transfer traveller details to the To-Share sheet",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Registration and bookings",
     "after": [
      "BAL03"
     ]
    },
    {
     "id": "BAL05",
     "t": "Send the booking confirmation",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Registration and bookings",
     "after": [
      "BAL04"
     ]
    }
   ]
  },
  {
   "name": "Payments",
   "steps": [
    {
     "id": "BAL06",
     "t": "Receive the deposit",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Payments",
     "after": [
      "BAL05"
     ]
    },
    {
     "id": "BAL07",
     "t": "Check the deposit amount is correct and every guest is paid for",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Payments",
     "after": [
      "BAL06"
     ]
    },
    {
     "id": "BAL08",
     "t": "Send the invoice for the 2nd instalment",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Payments",
     "after": [
      "BAL07"
     ]
    },
    {
     "id": "BAL09",
     "t": "Send the \"Invoice incoming, look out for your inbox\" email (2nd instalment)",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Payments",
     "after": [
      "BAL08"
     ]
    },
    {
     "id": "BAL10",
     "t": "Send payment reminders for unpaid 2nd-instalment invoices",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Payments",
     "after": [
      "BAL09"
     ]
    },
    {
     "id": "BAL11",
     "t": "Record amounts paid in the Accounts sheet (2nd instalment)",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Payments",
     "after": [
      "BAL10"
     ]
    },
    {
     "id": "BAL12",
     "t": "Send the invoice for the 3rd instalment",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Payments",
     "after": [
      "BAL11"
     ]
    },
    {
     "id": "BAL13",
     "t": "Send the \"Invoice incoming, look out for your inbox\" email (3rd instalment)",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Payments",
     "after": [
      "BAL12"
     ]
    },
    {
     "id": "BAL14",
     "t": "Send payment reminders for unpaid 3rd-instalment invoices",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Payments",
     "after": [
      "BAL13"
     ]
    },
    {
     "id": "BAL15",
     "t": "Record amounts paid in the Accounts sheet (3rd instalment)",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Payments",
     "after": [
      "BAL14"
     ]
    }
   ]
  },
  {
   "name": "Travel arrangements",
   "steps": [
    {
     "id": "BAL16",
     "t": "Send travel details and the passport collection form",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Travel arrangements",
     "after": [
      "BAL15"
     ]
    },
    {
     "id": "BAL17",
     "t": "Collect travellers' data",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Travel arrangements",
     "after": [
      "BAL16"
     ]
    },
    {
     "id": "BAL18",
     "t": "Record the data to the sheets",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Travel arrangements",
     "after": [
      "BAL17"
     ]
    },
    {
     "id": "BAL19",
     "t": "Coordinate with the travel partner",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Travel arrangements",
     "after": [
      "BAL18"
     ]
    },
    {
     "id": "BAL20",
     "t": "Confirm pre-departure hotel arrangements",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Travel arrangements",
     "after": [
      "BAL19"
     ]
    },
    {
     "id": "BAL21",
     "t": "Organise and confirm airport transfers",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Travel arrangements",
     "after": [
      "BAL20"
     ]
    },
    {
     "id": "BAL22",
     "t": "Confirm island flights",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Travel arrangements",
     "after": [
      "BAL21"
     ]
    }
   ]
  },
  {
   "name": "Final pre-event checks",
   "steps": [
    {
     "id": "BAL23",
     "t": "Finalise traveller lists",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Final pre-event checks",
     "after": [
      "BAL22"
     ]
    },
    {
     "id": "BAL24",
     "t": "Reconcile payments",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Final pre-event checks",
     "after": [
      "BAL23"
     ]
    },
    {
     "id": "BAL25",
     "t": "Confirm room allocations",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Final pre-event checks",
     "after": [
      "BAL24"
     ]
    },
    {
     "id": "BAL26",
     "t": "Confirm all travel arrangements",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Final pre-event checks",
     "after": [
      "BAL25"
     ]
    },
    {
     "id": "BAL27",
     "t": "Submit final guest requirements to Balesin",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Final pre-event checks",
     "after": [
      "BAL26"
     ]
    },
    {
     "id": "BAL28",
     "t": "Finalise sheets: make sure no one is missed",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Final pre-event checks",
     "after": [
      "BAL27"
     ]
    },
    {
     "id": "BAL29",
     "t": "Finalise event materials and program",
     "txt": "date to set",
     "owner": "",
     "when": {
      "k": "tbc"
     },
     "src": "Balesin flowchart · Final pre-event checks",
     "after": [
      "BAL28"
     ]
    }
   ]
  }
 ]
}$wf$::jsonb),
  '{ETYPES}',
  coalesce((SELECT jsonb_agg(e) FROM jsonb_array_elements(value->'ETYPES') e
            WHERE e->>'id' NOT IN ('mm', 'fwai', 'dale', 'balesin')), '[]'::jsonb)
  || $et$[{"id": "mm", "label": "Marketing Monday", "tier": "small", "wf": "wle", "info": "Weekly Live Events flowchart (with Fun with AI Friday)"}, {"id": "fwai", "label": "Fun with AI Friday", "tier": "small", "wf": "wle", "info": "Weekly Live Events flowchart (with Marketing Monday)"}, {"id": "dale", "label": "Dale Direct", "tier": "small", "wf": "dale", "info": "Dale Direct flowchart (on-the-day steps)"}, {"id": "balesin", "label": "Balesin (Fast Track, Elite, Masters)", "tier": "big", "wf": "balesin", "info": "Balesin flowchart: order of steps, no timings"}]$et$::jsonb)
WHERE key = 'eventref';

-- Default roles for the steps (only where none is set yet, so changes made on the Roles page are kept)
INSERT INTO public.cc_step_roles (workflow, step_id, role_id)
SELECT v.workflow, v.step_id, v.role_id
FROM (VALUES
  ('wle', 'WL01', 'crm-automations')
,  ('wle', 'WL02', 'tech-infrastructure')
,  ('wle', 'WL03', 'outbound-support')
,  ('wle', 'WL04', 'crm-automations')
,  ('wle', 'WL05', 'graphic-designer')
,  ('wle', 'WL06', 'tech-infrastructure')
,  ('wle', 'WL07', 'member-concierge')
,  ('wle', 'WL08', 'member-concierge')
,  ('wle', 'WL09', 'crm-automations')
,  ('wle', 'WL10', 'outbound-support')
,  ('wle', 'WL11', 'studio-events')
,  ('wle', 'WL12', 'studio-events')
,  ('wle', 'WL13', 'outbound-support')
,  ('wle', 'WL14', 'special-projects')
,  ('wle', 'WL15', 'outbound-support')
,  ('wle', 'WL16', 'member-concierge')
,  ('wle', 'WL17', 'outbound-support')
,  ('wle', 'WL18', 'content-coordinator')
,  ('wle', 'WL19', 'studio-events')
,  ('wle', 'WL20', 'studio-events')
,  ('wle', 'WL21', 'outbound-support')
,  ('wle', 'WL22', 'special-projects')
,  ('wle', 'WL23', 'video-editor')
,  ('wle', 'WL24', 'tech-infrastructure')
,  ('dale', 'DDR1', 'management-assistant')
,  ('dale', 'DDR2', 'management-assistant')
,  ('dale', 'DDR3', 'management-assistant')
,  ('dale', 'DDR4', 'management-assistant')
,  ('dale', 'DDR5', 'management-assistant')
,  ('dale', 'DDR6', 'management-assistant')
,  ('balesin', 'BAL06', 'accounts-operations')
,  ('balesin', 'BAL07', 'accounts-operations')
,  ('balesin', 'BAL08', 'accounts-operations')
,  ('balesin', 'BAL09', 'accounts-operations')
,  ('balesin', 'BAL10', 'accounts-operations')
,  ('balesin', 'BAL11', 'accounts-operations')
,  ('balesin', 'BAL12', 'accounts-operations')
,  ('balesin', 'BAL13', 'accounts-operations')
,  ('balesin', 'BAL14', 'accounts-operations')
,  ('balesin', 'BAL15', 'accounts-operations')
,  ('balesin', 'BAL24', 'accounts-operations')
) AS v(workflow, step_id, role_id)
WHERE EXISTS (SELECT 1 FROM public.cc_roles r WHERE r.id = v.role_id)
ON CONFLICT (workflow, step_id) DO NOTHING;

-- Check: expect wle 24 steps, dale 6, balesin 29
SELECT k AS workflow,
       (SELECT count(*) FROM jsonb_array_elements(value->'WF'->k->'stages') s, jsonb_array_elements(s->'steps')) AS steps,
       (SELECT count(*) FROM public.cc_step_roles WHERE workflow = k) AS steps_with_a_role
FROM public.cc_settings, unnest(ARRAY['wle', 'dale', 'balesin']) AS k
WHERE key = 'eventref';
