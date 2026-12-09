-- Repeating tasks for the Weekly Newsletter and the Monthly Members Update.
-- Copy goes to the Member Communications Officer, graphics to the Graphic Designer (whoever holds the role).
-- Newsletter sends every Monday: copy due the Wednesday before, graphics the Thursday before.
-- Members Update sends on the 1st: copy due 7 days before, graphics 5 days before.
-- Change or pause them in the Command Centre: Setup › Repeating tasks. Safe to re-run.

INSERT INTO public.cc_recurring (id, title, description, role_id, cadence, anchor, lead_days, created_by) VALUES
  ('rec-newsletter-copy', 'Weekly Newsletter: write the copy',
   'Write the newsletter copy for Monday''s send.', 'member-comms', 'weekly', '2026-12-14', 5, 'Setup'),
  ('rec-newsletter-graphics', 'Weekly Newsletter: graphics',
   'Create the graphics/banners for Monday''s newsletter.', 'graphic-designer', 'weekly', '2026-12-14', 4, 'Setup'),
  ('rec-members-update-copy', 'Monthly Members Update: write the copy',
   'Write the Monthly Members Update copy (include the month''s events and live sessions).', 'member-comms',
   'monthly', '2027-01-01', 7, 'Setup'),
  ('rec-members-update-graphics', 'Monthly Members Update: graphics',
   'Create the graphics for the Monthly Members Update.', 'graphic-designer', 'monthly', '2027-01-01', 5, 'Setup')
ON CONFLICT (id) DO NOTHING;

SELECT public.cc_generate_recurring() AS tasks_created;

-- Check
SELECT title, due, person_id IS NOT NULL AS assigned FROM public.cc_tasks WHERE source = 'recurring' ORDER BY due;
