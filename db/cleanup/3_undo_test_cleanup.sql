-- Test data cleanup, undo: brings back every task step 2 removed (marked "Test data cleanup").
UPDATE public.cc_tasks SET removed = false, removed_at = NULL, removed_by = ''
WHERE removed AND removed_by = 'Test data cleanup'
RETURNING id, title;
