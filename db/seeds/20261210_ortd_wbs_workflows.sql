-- Online Round Table Day and Wealth Building Summit workflows (Dec 2026).
-- Both use the Deep Dive steps and roles, with lead times adjusted:
--   Wealth Building Summit starts 60 days out (promotion at 40, 30, 20 and 10 days).
--   Online Round Table Day starts 30 days out (promotion at 20, 15, 10 and 5 days).
-- Day-before, on-the-day and after-event steps are the same as Deep Dive. Roles are copied from the Deep Dive steps
-- (change them on the Roles page). Links both event types to their workflow. Nothing else changes. Safe to re-run.

UPDATE public.cc_settings
SET value = jsonb_set(jsonb_set(jsonb_set(value,
  '{WF,wbs}', $wf${
 "type": "wbs",
 "label": "Wealth Building Summit",
 "notes": [
  "Same steps and roles as Deep Dive, with lead times scaled: starts 60 days out. Big tier event."
 ],
 "stages": [
  {
   "name": "60 days out",
   "steps": [
    {
     "c": "SPK",
     "t": "Confirm speaker & topic",
     "id": "WB01",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R26",
     "txt": "60 days out",
     "desc": "Reach out to speakers in advance to notify about date",
     "when": {
      "k": "before",
      "d": 60
     }
    },
    {
     "c": "GFX",
     "t": "Graphic assets (16x9, email banners, holding slide)",
     "id": "WB02",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R27",
     "txt": "60 days out",
     "desc": "Prepare Graphics assets needed for the Deepdive, Including 16x9/Email banners/Holding Slide",
     "when": {
      "k": "before",
      "d": 60
     }
    },
    {
     "c": "REG",
     "t": "Registration form in Ontraport",
     "id": "WB03",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R28",
     "txt": "60 days out",
     "desc": "Prepare the Registration form in Ontraport",
     "when": {
      "k": "before",
      "d": 60
     }
    },
    {
     "c": "EML",
     "t": "Email copies: promotional/newsletter, confirmation, reminder",
     "id": "WB04",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R29",
     "txt": "60 days out",
     "desc": "Prepare the Email copies/Sequences for the event",
     "when": {
      "k": "before",
      "d": 60
     }
    }
   ]
  },
  {
   "name": "Promotion",
   "steps": [
    {
     "c": "SOC",
     "t": "Social media post: 1 of 4",
     "id": "WB05",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R31",
     "txt": "40 days out",
     "desc": "Promote the upcoming Deep Dive on social media once a week (ideally 1 post per week)",
     "when": {
      "k": "before",
      "d": 40
     }
    },
    {
     "c": "REG",
     "t": "Update landing page (speaker details, topic) and check the rego form",
     "id": "WB06",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R32",
     "txt": "40 days out",
     "desc": "Update the Landing page with the Speaker Details and Topic. Also Check if the registration form is updated",
     "when": {
      "k": "before",
      "d": 40
     }
    },
    {
     "c": "SOC",
     "t": "Social media post: 2 of 4",
     "id": "WB07",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R31",
     "txt": "30 days out",
     "desc": "",
     "when": {
      "k": "before",
      "d": 30
     }
    },
    {
     "c": "SOC",
     "t": "Social media post: 3 of 4",
     "id": "WB08",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R31",
     "txt": "20 days out",
     "desc": "",
     "when": {
      "k": "before",
      "d": 20
     }
    },
    {
     "c": "SOC",
     "t": "Social media post: 4 of 4",
     "id": "WB09",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R31",
     "txt": "10 days out",
     "desc": "",
     "when": {
      "k": "before",
      "d": 10
     }
    }
   ]
  },
  {
   "name": "Day before",
   "steps": [
    {
     "c": "SPK",
     "t": "Speaker check-in (handouts / links)",
     "id": "WB10",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R33",
     "txt": "ideally within the week / day before",
     "desc": "Reach out to the Speaker to check in with them and ask what they need or if they have anything to share during their session",
     "when": {
      "d": 1,
      "k": "before"
     }
    }
   ]
  },
  {
   "name": "On the day",
   "steps": [
    {
     "c": "ONL",
     "t": "Zoom support: check studio setup (slides, holding slide, audio, video)",
     "id": "WB11",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R34",
     "txt": "during",
     "when": {
      "k": "day"
     }
    },
    {
     "c": "LIV",
     "t": "Zoom support: chat support (questions, resources, handouts, links)",
     "id": "WB12",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R35",
     "txt": "during",
     "when": {
      "k": "day"
     }
    },
    {
     "c": "LIV",
     "t": "Speaker setup / support",
     "id": "WB13",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R36",
     "txt": "during",
     "when": {
      "k": "day"
     }
    },
    {
     "c": "LIV",
     "t": "Support inbox monitor",
     "id": "WB14",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R37",
     "txt": "during",
     "when": {
      "k": "day"
     }
    },
    {
     "c": "LIV",
     "t": "FB page / group monitor",
     "id": "WB15",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R38",
     "txt": "during",
     "when": {
      "k": "day"
     }
    },
    {
     "c": "LIV",
     "t": "Dialpad members support",
     "id": "WB16",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R39",
     "txt": "during",
     "when": {
      "k": "day"
     }
    },
    {
     "c": "REC",
     "t": "Screen recording",
     "id": "WB17",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R40",
     "txt": "during",
     "when": {
      "k": "day"
     }
    },
    {
     "c": "SOC",
     "t": "Social media live posting",
     "id": "WB18",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R41",
     "txt": "during",
     "when": {
      "k": "day"
     }
    }
   ]
  },
  {
   "name": "After the event",
   "steps": [
    {
     "c": "REC",
     "t": "Upload recording with transcript to website",
     "id": "WB19",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R44",
     "txt": "1–2 days after",
     "flag": "Order to confirm: the sheet has the website upload (1–2 days) before the Wistia edit (2–3 days)",
     "when": {
      "d": 2,
      "k": "after"
     }
    },
    {
     "c": "REC",
     "t": "Edit screen recording & upload to Wistia",
     "id": "WB20",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R43",
     "txt": "2–3 days after",
     "when": {
      "d": 3,
      "k": "after"
     }
    },
    {
     "c": "SOC",
     "t": "Social media recap post",
     "id": "WB21",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R42",
     "txt": "recap for the week",
     "flag": "Timing to confirm: 'recap for the week' (set to 7 days after)",
     "when": {
      "d": 7,
      "k": "after"
     }
    }
   ]
  }
 ],
 "yearly": [
  {
   "t": "Zoom meeting room set up in Dale's Zoom account",
   "src": "SHEET R30",
   "when": "start of the year"
  }
 ]
}$wf$::jsonb),
  '{WF,ortd}', $wf${
 "type": "ortd",
 "label": "Online Round Table Day",
 "notes": [
  "Same steps and roles as Deep Dive, with lead times scaled: starts 30 days out. Platinum Exclusive: emails go to Platinum members."
 ],
 "stages": [
  {
   "name": "30 days out",
   "steps": [
    {
     "c": "SPK",
     "t": "Confirm speaker & topic",
     "id": "OR01",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R26",
     "txt": "30 days out",
     "desc": "Reach out to speakers in advance to notify about date",
     "when": {
      "k": "before",
      "d": 30
     }
    },
    {
     "c": "GFX",
     "t": "Graphic assets (16x9, email banners, holding slide)",
     "id": "OR02",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R27",
     "txt": "30 days out",
     "desc": "Prepare Graphics assets needed for the Deepdive, Including 16x9/Email banners/Holding Slide",
     "when": {
      "k": "before",
      "d": 30
     }
    },
    {
     "c": "REG",
     "t": "Registration form in Ontraport",
     "id": "OR03",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R28",
     "txt": "30 days out",
     "desc": "Prepare the Registration form in Ontraport",
     "when": {
      "k": "before",
      "d": 30
     }
    },
    {
     "c": "EML",
     "t": "Email copies: promotional/newsletter, confirmation, reminder",
     "id": "OR04",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R29",
     "txt": "30 days out",
     "desc": "Prepare the Email copies/Sequences for the event",
     "when": {
      "k": "before",
      "d": 30
     }
    }
   ]
  },
  {
   "name": "Promotion",
   "steps": [
    {
     "c": "SOC",
     "t": "Social media post: 1 of 4",
     "id": "OR05",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R31",
     "txt": "20 days out",
     "desc": "Promote the upcoming Deep Dive on social media once a week (ideally 1 post per week)",
     "when": {
      "k": "before",
      "d": 20
     }
    },
    {
     "c": "REG",
     "t": "Update landing page (speaker details, topic) and check the rego form",
     "id": "OR06",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R32",
     "txt": "20 days out",
     "desc": "Update the Landing page with the Speaker Details and Topic. Also Check if the registration form is updated",
     "when": {
      "k": "before",
      "d": 20
     }
    },
    {
     "c": "SOC",
     "t": "Social media post: 2 of 4",
     "id": "OR07",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R31",
     "txt": "15 days out",
     "desc": "",
     "when": {
      "k": "before",
      "d": 15
     }
    },
    {
     "c": "SOC",
     "t": "Social media post: 3 of 4",
     "id": "OR08",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R31",
     "txt": "10 days out",
     "desc": "",
     "when": {
      "k": "before",
      "d": 10
     }
    },
    {
     "c": "SOC",
     "t": "Social media post: 4 of 4",
     "id": "OR09",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R31",
     "txt": "5 days out",
     "desc": "",
     "when": {
      "k": "before",
      "d": 5
     }
    }
   ]
  },
  {
   "name": "Day before",
   "steps": [
    {
     "c": "SPK",
     "t": "Speaker check-in (handouts / links)",
     "id": "OR10",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R33",
     "txt": "ideally within the week / day before",
     "desc": "Reach out to the Speaker to check in with them and ask what they need or if they have anything to share during their session",
     "when": {
      "d": 1,
      "k": "before"
     }
    }
   ]
  },
  {
   "name": "On the day",
   "steps": [
    {
     "c": "ONL",
     "t": "Zoom support: check studio setup (slides, holding slide, audio, video)",
     "id": "OR11",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R34",
     "txt": "during",
     "when": {
      "k": "day"
     }
    },
    {
     "c": "LIV",
     "t": "Zoom support: chat support (questions, resources, handouts, links)",
     "id": "OR12",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R35",
     "txt": "during",
     "when": {
      "k": "day"
     }
    },
    {
     "c": "LIV",
     "t": "Speaker setup / support",
     "id": "OR13",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R36",
     "txt": "during",
     "when": {
      "k": "day"
     }
    },
    {
     "c": "LIV",
     "t": "Support inbox monitor",
     "id": "OR14",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R37",
     "txt": "during",
     "when": {
      "k": "day"
     }
    },
    {
     "c": "LIV",
     "t": "FB page / group monitor",
     "id": "OR15",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R38",
     "txt": "during",
     "when": {
      "k": "day"
     }
    },
    {
     "c": "LIV",
     "t": "Dialpad members support",
     "id": "OR16",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R39",
     "txt": "during",
     "when": {
      "k": "day"
     }
    },
    {
     "c": "REC",
     "t": "Screen recording",
     "id": "OR17",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R40",
     "txt": "during",
     "when": {
      "k": "day"
     }
    },
    {
     "c": "SOC",
     "t": "Social media live posting",
     "id": "OR18",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R41",
     "txt": "during",
     "when": {
      "k": "day"
     }
    }
   ]
  },
  {
   "name": "After the event",
   "steps": [
    {
     "c": "REC",
     "t": "Upload recording with transcript to website",
     "id": "OR19",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R44",
     "txt": "1–2 days after",
     "flag": "Order to confirm: the sheet has the website upload (1–2 days) before the Wistia edit (2–3 days)",
     "when": {
      "d": 2,
      "k": "after"
     }
    },
    {
     "c": "REC",
     "t": "Edit screen recording & upload to Wistia",
     "id": "OR20",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R43",
     "txt": "2–3 days after",
     "when": {
      "d": 3,
      "k": "after"
     }
    },
    {
     "c": "SOC",
     "t": "Social media recap post",
     "id": "OR21",
     "src": "Deep Dive workflow (lead times adjusted) · SHEET R42",
     "txt": "recap for the week",
     "flag": "Timing to confirm: 'recap for the week' (set to 7 days after)",
     "when": {
      "d": 7,
      "k": "after"
     }
    }
   ]
  }
 ],
 "yearly": [
  {
   "t": "Zoom meeting room set up in Dale's Zoom account",
   "src": "SHEET R30",
   "when": "start of the year"
  }
 ]
}$wf$::jsonb),
  '{ETYPES}',
  coalesce((SELECT jsonb_agg(CASE
                    WHEN e->>'id' = 'wbs'  THEN e || '{"wf": "wbs",  "info": "Deep Dive workflow, lead times adjusted (starts 60 days out)"}'::jsonb
                    WHEN e->>'id' = 'ortd' THEN e || '{"wf": "ortd", "info": "Deep Dive workflow, lead times adjusted (starts 30 days out)"}'::jsonb
                    ELSE e END)
            FROM jsonb_array_elements(value->'ETYPES') e), '[]'::jsonb))
WHERE key = 'eventref';

-- Roles: the same role as the matching Deep Dive step (only where none is set yet)
INSERT INTO public.cc_step_roles (workflow, step_id, role_id)
SELECT w.workflow, w.prefix || substr(sr.step_id, 3), sr.role_id
FROM public.cc_step_roles sr
CROSS JOIN (VALUES ('wbs', 'WB'), ('ortd', 'OR')) AS w(workflow, prefix)
WHERE sr.workflow = 'dd'
ON CONFLICT (workflow, step_id) DO NOTHING;

-- Check: expect 21 steps each, 21 with a role each, and both event types linked
SELECT k AS workflow,
       (SELECT count(*) FROM jsonb_array_elements(value->'WF'->k->'stages') s, jsonb_array_elements(s->'steps')) AS steps,
       (SELECT count(*) FROM public.cc_step_roles WHERE workflow = k) AS steps_with_a_role,
       (SELECT e->>'wf' FROM jsonb_array_elements(value->'ETYPES') e WHERE e->>'id' = k) AS event_type_uses
FROM public.cc_settings, unnest(ARRAY['wbs', 'ortd']) AS k
WHERE key = 'eventref';
