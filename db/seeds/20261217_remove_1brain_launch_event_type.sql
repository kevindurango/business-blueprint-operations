-- 1Brain Launch is taken out of the Command Centre's events: its event type is removed from the event reference
-- (Setup › Workflows & event types), with any tier set for it, and the 2027 reference list. The calendar keeps
-- any 1Brain Launch entries (the app also leaves them out of Events). Safe to run again. One statement.
WITH ref AS (
  UPDATE public.cc_settings s
  SET value = s.value
      || jsonb_build_object('ETYPES', coalesce((SELECT jsonb_agg(e ORDER BY o) FROM jsonb_array_elements(s.value->'ETYPES') WITH ORDINALITY t(e, o)
                                                 WHERE e->>'id' <> 'launch'), '[]'))
      || jsonb_build_object('CAL_EVENTS', coalesce((SELECT jsonb_agg(e ORDER BY o) FROM jsonb_array_elements(s.value->'CAL_EVENTS') WITH ORDINALITY t(e, o)
                                                     WHERE e->>'type' <> 'launch'), '[]')),
      updated_at = now()
  WHERE s.key = 'eventref'
    AND (EXISTS (SELECT 1 FROM jsonb_array_elements(s.value->'ETYPES') e WHERE e->>'id' = 'launch')
      OR EXISTS (SELECT 1 FROM jsonb_array_elements(s.value->'CAL_EVENTS') e WHERE e->>'type' = 'launch'))
  RETURNING 1
), types AS (
  UPDATE public.cc_settings
  SET value = value || jsonb_build_object('tiers', coalesce(value->'tiers', '{}') - 'launch',
                                          'noWorkflow', coalesce(value->'noWorkflow', '[]') - 'launch'),
      updated_at = now()
  WHERE key = 'eventtypes' AND (value->'tiers' ? 'launch' OR value->'noWorkflow' ? 'launch')
  RETURNING 1
)
SELECT '1Brain Launch removed from the event types' AS item,
       CASE WHEN EXISTS (SELECT 1 FROM ref) THEN 'done' ELSE 'already removed' END AS result;
