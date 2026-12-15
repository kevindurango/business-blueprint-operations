-- Business Blueprint Consultants: Luke Taylor and Rodney Owen are separate consultants, not one role
-- with a backup. Luke keeps the existing "consultant" role; Rodney gets his own role; each is the other's
-- backup (the backup gets a step only when the role's person isn't on the team list).
-- The workflow steps on the consultant role (Facilitate the A-Team session; AUS Sales Tour post-tour
-- sales calls, consultations for booked members, consultant call) stay with Luke's role: to give a step
-- to Rodney, pick his role for it in Setup → Workflows & event types. Existing tasks are not changed.
-- Safe to run again.

DO $$
DECLARE luke uuid; rodney uuid;
BEGIN
  SELECT id INTO luke FROM cc_people WHERE name ILIKE 'Luke Taylor' ORDER BY active DESC LIMIT 1;
  SELECT id INTO rodney FROM cc_people WHERE name ILIKE 'Rodney Owen' ORDER BY active DESC LIMIT 1;
  IF rodney IS NULL THEN
    RAISE EXCEPTION 'Rodney Owen is not on the team list: add him there first, then run this again.';
  END IF;

  -- Luke's role, named for him so the two roles can be told apart in the workflow editor; Rodney backs him up.
  UPDATE cc_roles
  SET title = 'Business Blueprint Consultant (Luke Taylor)',
      person_id = coalesce(person_id, luke),
      backup_person_id = rodney,
      updated_at = now()
  WHERE id = 'consultant';

  -- Rodney's own role, listed right after Luke's; Luke backs him up.
  INSERT INTO cc_roles (id, title, person_id, backup_person_id, active, sort)
  SELECT 'consultant-rodney', 'Business Blueprint Consultant (Rodney Owen)', rodney,
         (SELECT person_id FROM cc_roles WHERE id = 'consultant'), true,
         coalesce((SELECT sort FROM cc_roles WHERE id = 'consultant'), 0)
  ON CONFLICT (id) DO UPDATE SET person_id = EXCLUDED.person_id,
                                 backup_person_id = EXCLUDED.backup_person_id,
                                 active = true, updated_at = now();
END $$;

SELECT r.id, r.title, p.name AS person, b.name AS backup,
       (SELECT count(*) FROM cc_step_roles s WHERE s.role_id = r.id) AS workflow_steps
FROM cc_roles r
LEFT JOIN cc_people p ON p.id = r.person_id
LEFT JOIN cc_people b ON b.id = r.backup_person_id
WHERE r.id IN ('consultant', 'consultant-rodney')
ORDER BY r.sort, r.id;
