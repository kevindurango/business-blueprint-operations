-- International Conference uses the Balesin workflow (same flowchart: registration and bookings, payments,
-- travel arrangements, final pre-event checks). Any calendar event of the "Int'l Conference" type now offers it,
-- not only events with "Balesin" in the title. The workflow is renamed to say so. Run after
-- 20261210_new_event_workflows.sql. Nothing else changes. Safe to re-run.

UPDATE public.cc_settings
SET value = jsonb_set(jsonb_set(value,
  '{WF,balesin,label}', '"International Conference (Balesin)"'::jsonb),
  '{ETYPES}',
  coalesce((SELECT jsonb_agg(CASE WHEN e->>'id' = 'intl'
                                  THEN e || '{"wf": "balesin", "info": "Balesin flowchart (International Conference): order of steps, no timings"}'::jsonb
                                  ELSE e END)
            FROM jsonb_array_elements(value->'ETYPES') e), '[]'::jsonb))
WHERE key = 'eventref' AND value->'WF' ? 'balesin';

-- Check: expect the workflow's new name and the Int'l Conference type using it
SELECT value->'WF'->'balesin'->>'label' AS workflow,
       (SELECT e->>'wf' FROM jsonb_array_elements(value->'ETYPES') e WHERE e->>'id' = 'intl') AS intl_conference_uses
FROM public.cc_settings WHERE key = 'eventref';
