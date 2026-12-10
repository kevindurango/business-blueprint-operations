-- International Conference workflow (Dec 2026): international conferences such as BALESIN Fast Track and Elite
-- get the normal Conference (in-person) steps AND the Balesin travel and booking steps, in one project:
--   * the 45 Conference steps (speakers, banners, email sequence, promo, Zoom, recordings), timed as for a conference;
--   * the 29 Balesin steps (registration and bookings, payments, travel arrangements, final pre-event checks), which
--     unlock in order and have no timings yet: an admin sets their due dates.
-- Built from the two existing workflows, so it carries their current steps. Roles are copied from them (change them
-- on the Roles page). Int'l Conference events, and events with "Balesin" in the title, use it.
-- Run after 20261210_new_event_workflows.sql. Safe to re-run.

UPDATE public.cc_settings
SET value = jsonb_set(jsonb_set(value,
  '{WF,intlconf}',
  jsonb_build_object(
    'type', 'intlconf',
    'label', 'International Conference',
    'notes', jsonb_build_array(
      'The Conference (in-person) steps plus the Balesin travel and booking steps.',
      'Travel and booking steps have no timings yet: they unlock in order and an admin sets each due date.'),
    'stages', (value->'WF'->'conf'->'stages')
              || (SELECT jsonb_agg(s || jsonb_build_object('name', 'Travel & bookings: ' || (s->>'name')))
                  FROM jsonb_array_elements(value->'WF'->'balesin'->'stages') s))),
  '{ETYPES}',
  coalesce((SELECT jsonb_agg(CASE
              WHEN e->>'id' = 'intl'    THEN e || '{"wf": "intlconf", "info": "Conference steps + Balesin travel and booking steps"}'::jsonb
              WHEN e->>'id' = 'balesin' THEN e || '{"wf": "intlconf", "info": "Conference steps + Balesin travel and booking steps"}'::jsonb
              ELSE e END)
            FROM jsonb_array_elements(value->'ETYPES') e), '[]'::jsonb))
WHERE key = 'eventref' AND value->'WF' ? 'conf' AND value->'WF' ? 'balesin';

-- Roles: the same role as the step in the Conference or Balesin workflow (only where none is set yet)
INSERT INTO public.cc_step_roles (workflow, step_id, role_id)
SELECT 'intlconf', step_id, role_id FROM public.cc_step_roles WHERE workflow IN ('conf', 'balesin')
ON CONFLICT (workflow, step_id) DO NOTHING;

-- Check: expect 74 steps (45 + 29), 56 with a role (45 + 11), and both event types using it
SELECT (SELECT count(*) FROM jsonb_array_elements(value->'WF'->'intlconf'->'stages') s, jsonb_array_elements(s->'steps')) AS steps,
       (SELECT count(*) FROM public.cc_step_roles WHERE workflow = 'intlconf') AS steps_with_a_role,
       (SELECT string_agg(e->>'id' || ' -> ' || (e->>'wf'), ', ') FROM jsonb_array_elements(value->'ETYPES') e
         WHERE e->>'id' IN ('intl', 'balesin')) AS event_types
FROM public.cc_settings WHERE key = 'eventref';
