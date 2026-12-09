-- Dale's and Dean's travel days are visible to admins only.
-- Before, every calendar entry (travel included) could be read by anyone, even without signing in.
-- Now rows of type 'daletravel' / 'deantravel' are only returned to signed-in users with the admin role;
-- everyone else simply doesn't receive them, so the black travel line disappears from their Master Calendar.
-- Safe to re-run.

CREATE OR REPLACE FUNCTION public.can_see_principal_travel() RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT auth.uid() IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = 'admin'::public.app_role);
$$;
REVOKE ALL ON FUNCTION public.can_see_principal_travel() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_see_principal_travel() TO anon, authenticated;

DROP POLICY IF EXISTS "Public non-declined calendar events" ON public.custom_events;
CREATE POLICY "Public non-declined calendar events" ON public.custom_events
  FOR SELECT TO anon, authenticated
  USING (
    leave_status IS DISTINCT FROM 'declined'
    AND (category NOT IN ('daletravel', 'deantravel') OR public.can_see_principal_travel())
  );

-- The "Requesters can read declined leave" policy lets the person who saved an entry read it back.
-- Keep that from re-opening travel to a non-admin who happened to save it.
DROP POLICY IF EXISTS "Requesters can read declined leave" ON public.custom_events;
CREATE POLICY "Requesters can read declined leave" ON public.custom_events
  FOR SELECT TO authenticated
  USING (
    owner_id = auth.uid()
    AND (category NOT IN ('daletravel', 'deantravel') OR public.can_see_principal_travel())
  );

-- Check: expect 2 policies listed with the travel rule.
SELECT polname, pg_get_expr(polqual, polrelid) FROM pg_policy
WHERE polrelid = 'public.custom_events'::regclass AND polcmd = 'r';
