-- Meetings for team members: anyone on the team list can upload their own meeting transcripts and turn the action
-- items into tasks for themselves only.
--   scope 'team': an admin's meeting; suggestions go to anyone, created by the admin (as before).
--   scope 'self': someone's own meeting; the AI is asked for that person's action items, and tasks can only be
--                 created for them (cc_add_my_meeting_task).
-- Team members see only the meetings they uploaded. Admins still see every meeting.
-- Run once in Supabase → SQL Editor. Safe to run again.

ALTER TABLE public.cc_meetings ADD COLUMN IF NOT EXISTS owner_user uuid DEFAULT auth.uid();
ALTER TABLE public.cc_meetings ADD COLUMN IF NOT EXISTS owner_person uuid REFERENCES public.cc_people(id) ON DELETE SET NULL;
ALTER TABLE public.cc_meetings ADD COLUMN IF NOT EXISTS scope text NOT NULL DEFAULT 'team';
ALTER TABLE public.cc_meetings DROP CONSTRAINT IF EXISTS cc_meetings_scope_check;
ALTER TABLE public.cc_meetings ADD CONSTRAINT cc_meetings_scope_check CHECK (scope IN ('team', 'self'));

-- A team member's own meetings (admins keep cc_meetings_admin, which covers everything).
DROP POLICY IF EXISTS cc_meetings_own ON public.cc_meetings;
CREATE POLICY cc_meetings_own ON public.cc_meetings FOR ALL TO authenticated
  USING (public.cc_my_person() IS NOT NULL AND owner_user = auth.uid())
  WITH CHECK (public.cc_my_person() IS NOT NULL AND owner_user = auth.uid() AND scope = 'self'
              AND owner_person = public.cc_my_person());

-- Create a task for yourself from one of your own meetings.
CREATE OR REPLACE FUNCTION public.cc_add_my_meeting_task(p_meeting text, p_title text, p_description text,
                                                         p_due date, p_priority text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE me uuid := public.cc_my_person(); mt public.cc_meetings; new_id text;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Your sign-in isn''t linked to anyone on the team list. Ask an admin.'; END IF;
  SELECT * INTO mt FROM public.cc_meetings WHERE id = p_meeting;
  IF NOT FOUND OR mt.owner_user IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'You can only create tasks from meetings you uploaded.';
  END IF;
  IF length(trim(coalesce(p_title, ''))) = 0 THEN RAISE EXCEPTION 'Give the task a title'; END IF;
  INSERT INTO public.cc_tasks (title, description, person_id, due, priority, source, meeting_id, created_by, updated_by)
  VALUES (left(trim(p_title), 300), left(coalesce(p_description, ''), 4000), me, p_due,
          CASE WHEN p_priority IN ('critical','high','normal','low') THEN p_priority ELSE 'normal' END,
          'meeting', p_meeting, me, public.cc_by_label())
  RETURNING id INTO new_id;
  INSERT INTO public.cc_activity (task_id, text, by_label)
  VALUES (new_id, 'Created from the meeting "' || left(mt.title, 120) || '"', public.cc_by_label());
  RETURN new_id;
END $$;
REVOKE ALL ON FUNCTION public.cc_add_my_meeting_task(text, text, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cc_add_my_meeting_task(text, text, text, date, text) TO authenticated;
