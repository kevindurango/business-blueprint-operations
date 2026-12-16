-- OPTIONAL: give the initial Marketing team Member access (Ryly, Wayne, Kevin, Jerson, Jeffrey).
-- Access is data an admin chooses to grant, not something the app decides from names: the same can be done in
-- Command Centre › Marketing › Access, where levels are changed and access removed. This file only adds people
-- as Members (create content, work on their own pieces, submit for review). Choose Managers and Approvers on the
-- Access page. Command Centre admins already have full Marketing access.
-- Run after 20261218_01_marketing_calendar.sql. Safe to run again: people already in Marketing keep their level.

INSERT INTO public.marketing_members (person_id, level, added_by)
SELECT p.id, 'member', 'Initial Marketing team (Dec 2026)'
FROM public.cc_people p
WHERE p.active AND (p.name ILIKE 'Ryly %' OR p.name ILIKE 'Wayne %' OR p.name ILIKE 'Kevin %'
                    OR p.name ILIKE 'Jerson %' OR p.name ILIKE 'Jeffrey %')
ON CONFLICT (person_id) DO NOTHING;

-- Who has Marketing access now (check the five names are the right people).
SELECT p.name, p.role_title, m.level, m.added_by
FROM public.marketing_members m JOIN public.cc_people p ON p.id = m.person_id
ORDER BY p.name;
