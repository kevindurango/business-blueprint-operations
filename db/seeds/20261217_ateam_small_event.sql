-- A-Teams are a small event (was medium). Small events run by themselves: their tasks are created automatically,
-- and their projects aren't listed on the Projects page or in the team's My projects (their tasks are in people's
-- worklists as usual). Sets the A-Teams event type's tier, and clears any tier an admin set for it in the app.
-- Safe to run again. One statement.
WITH ref AS (
  UPDATE public.cc_settings s
  SET value = jsonb_set(s.value, '{ETYPES}', (
        SELECT jsonb_agg(CASE WHEN e->>'id' = 'ateam' THEN e || '{"tier": "small"}'::jsonb ELSE e END ORDER BY o)
        FROM jsonb_array_elements(s.value->'ETYPES') WITH ORDINALITY t(e, o))),
      updated_at = now()
  WHERE s.key = 'eventref'
  RETURNING 1
), types AS (
  UPDATE public.cc_settings
  SET value = jsonb_set(value, '{tiers}', coalesce(value->'tiers', '{}') - 'ateam'), updated_at = now()
  WHERE key = 'eventtypes' AND value->'tiers' ? 'ateam'
  RETURNING 1
)
SELECT 'A-Teams tier' AS item, 'small' AS result FROM ref;
