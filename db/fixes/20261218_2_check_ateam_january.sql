-- STEP 2 of 2: run AFTER the Command Centre has rebuilt the A-Team projects.
-- Checks January's reminder task ("Schedule and test the reminders…"). Any that is due on
-- Mon 28 Dec 2026, or on another day of the office closure (22 Dec – 4 Jan), moves to Mon 21 Dec,
-- and becomes active on Mon 14 Dec if it would otherwise start after its new due date.
-- Safe to run again. Returns January's tasks so you can check every due date.

UPDATE cc_tasks
SET due = DATE '2026-12-21',
    active_from = LEAST(coalesce(active_from, DATE '2026-12-14'), DATE '2026-12-14'),
    updated_at = now(), updated_by = 'A-Team rebuild: off the office closure'
WHERE project_id = 'wf-ateam-month-2027-01'
  AND NOT removed AND status <> 'done'
  AND (id LIKE 'wf-ateam-month-2027-01-AT04%' OR title ILIKE 'Schedule and test%reminder%')
  AND due BETWEEN DATE '2026-12-22' AND DATE '2027-01-04';

SELECT CASE WHEN id LIKE 'wf-ateam-month-2027-01-AT04%' THEN 'REMINDER'
            WHEN title ILIKE 'Schedule and test%reminder%' THEN 'REMINDER' ELSE '' END AS check_this,
       to_char(due, 'Dy DD Mon') AS due_on, to_char(active_from, 'Dy DD Mon') AS active_from_day,
       CASE WHEN due BETWEEN DATE '2026-12-22' AND DATE '2027-01-04' THEN 'IN CLOSURE' ELSE '' END AS closure,
       title, id
FROM cc_tasks
WHERE project_id = 'wf-ateam-month-2027-01' AND NOT removed
ORDER BY (id LIKE 'wf-ateam-month-2027-01-AT04%' OR title ILIKE 'Schedule and test%reminder%') DESC, cc_tasks.due, title;
