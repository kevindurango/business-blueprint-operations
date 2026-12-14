-- Fun with AI Friday has a fixed speaker: Andrew Wadsworth. Sets it on every AI Friday from today on that has no
-- speaker yet (the Add event form fills it in for new ones). Shown on the event and at the top of its project.
-- Safe to re-run. One statement, so it runs as-is in the Supabase SQL editor.
UPDATE public.custom_events
SET speaker = 'Andrew Wadsworth', revision = coalesce(revision, 0) + 1
WHERE category = 'funwithai' AND coalesce(end_date, date) >= current_date AND coalesce(trim(speaker), '') = ''
RETURNING title, date, speaker;
