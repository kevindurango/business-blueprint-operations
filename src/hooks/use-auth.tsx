import { useEffect, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export interface AuthState {
  session: Session | null;
  user: User | null;
  /** True only for team members holding the editor/admin role. */
  canEdit: boolean;
  isTeamMember: boolean;
  canReviewLeave: boolean;
  loading: boolean;
}

/**
 * Session + permission state. Everyone can read the calendar; only users with
 * the editor (or admin) role may add, edit, delete or reschedule events.
 */
// What the signed-in person may do, asked once per person and shared by every screen that needs it (the
// page fires several sign-in events as it opens; each used to ask the database again).
type Roles = { canEdit: boolean; isTeamMember: boolean; canReviewLeave: boolean };
const roleCache = new Map<string, Promise<Roles>>();
function rolesFor(userId: string): Promise<Roles> {
  let p = roleCache.get(userId);
  if (!p) {
    p = Promise.all([
      supabase.rpc("can_edit_events", { _user_id: userId }),
      supabase.rpc("is_team_member"),
      supabase.rpc("can_review_leave"),
    ]).then(([admin, team, reviewer]) => {
      // A failed check isn't kept: the next screen asks again.
      if (admin.error || team.error || reviewer.error) roleCache.delete(userId);
      return {
        canEdit: Boolean(admin.data),
        isTeamMember: Boolean(team.data),
        canReviewLeave: Boolean(reviewer.data),
      };
    });
    roleCache.set(userId, p);
  }
  return p;
}

export function useAuth(): AuthState {
  const [session, setSession] = useState<Session | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [isTeamMember, setIsTeamMember] = useState(false);
  const [canReviewLeave, setCanReviewLeave] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const resolveRole = async (next: Session | null) => {
      if (!next) {
        if (active) setCanEdit(false);
        if (active) {
          setIsTeamMember(false);
          setCanReviewLeave(false);
        }
        return;
      }
      const roles = await rolesFor(next.user.id);
      if (active) {
        setCanEdit(roles.canEdit);
        setIsTeamMember(roles.isTeamMember);
        setCanReviewLeave(roles.canReviewLeave);
      }
    };

    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (!["SIGNED_IN", "SIGNED_OUT", "USER_UPDATED", "INITIAL_SESSION"].includes(event)) return;
      if (event === "SIGNED_OUT" || event === "USER_UPDATED") roleCache.clear();
      setSession(next);
      queueMicrotask(() => void resolveRole(next));
    });

    void supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      setSession(data.session);
      await resolveRole(data.session);
      if (active) setLoading(false);
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  return { session, user: session?.user ?? null, canEdit, isTeamMember, canReviewLeave, loading };
}
