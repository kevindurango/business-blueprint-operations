-- Undo the 15 Dec 2026 clean-up: brings back every task it removed (marked "Clean-up 15 Dec 2026").
-- (The workflow step itself is restored from Setup › Workflows & event types › Workshop Wednesday › history.)
UPDATE public.cc_tasks SET removed = false, removed_at = NULL, removed_by = ''
WHERE removed AND removed_by = 'Clean-up 15 Dec 2026'
RETURNING title;
