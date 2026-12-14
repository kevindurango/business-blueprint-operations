-- Masterclass Days are not an event of their own: they're part of the in-person Conference, and the Masterclass
-- Day is for Platinum members only. The "Masterclass Days" event type is removed from the event reference
-- (Setup › Workflows & event types), with any tier set for it, and the Conference (in-person) type says so.
-- The calendar keeps its Masterclass days (still labelled "Platinum Only"). Safe to run again. One statement.
WITH ref AS (
  UPDATE public.cc_settings s
  SET value = s.value || jsonb_build_object('ETYPES', (
        SELECT jsonb_agg(CASE WHEN e->>'id' = 'conf'
                              THEN e || jsonb_build_object('info', 'Conference flowchart. Includes the Masterclass Day (Platinum members only) and the Business Blueprint days.')
                              ELSE e END ORDER BY o)
        FROM jsonb_array_elements(s.value->'ETYPES') WITH ORDINALITY t(e, o)
        WHERE e->>'id' <> 'masterclass')),
      updated_at = now()
  WHERE s.key = 'eventref'
    AND (EXISTS (SELECT 1 FROM jsonb_array_elements(s.value->'ETYPES') e WHERE e->>'id' = 'masterclass')
      OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(s.value->'ETYPES') e WHERE e->>'id' = 'conf' AND e->>'info' LIKE '%Masterclass Day%'))
  RETURNING 1
), types AS (
  UPDATE public.cc_settings
  SET value = value || jsonb_build_object('tiers', coalesce(value->'tiers', '{}') - 'masterclass',
                                          'noWorkflow', coalesce(value->'noWorkflow', '[]') - 'masterclass'),
      updated_at = now()
  WHERE key = 'eventtypes' AND (value->'tiers' ? 'masterclass' OR value->'noWorkflow' ? 'masterclass')
  RETURNING 1
)
SELECT 'Masterclass Days: part of the Conference' AS item,
       CASE WHEN EXISTS (SELECT 1 FROM ref) THEN 'done' ELSE 'already done' END AS result;
