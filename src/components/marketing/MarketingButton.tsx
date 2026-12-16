// On the calendar page: a shortcut to the Marketing calendar, shown only to people with Marketing access.
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Megaphone } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useMarketingLevel } from "@/lib/marketing/level";

const db = supabase as unknown as SupabaseClient;

/** Whether this person has Marketing, and how to open it (the admin section, or their own Marketing tab). */
export function useOpenMarketing(enabled = true) {
  const level = useMarketingLevel(enabled).data;
  const admin = useQuery({
    queryKey: ["cc-is-admin"],
    enabled: enabled && !!level,
    staleTime: 60_000,
    queryFn: async () => !!(await db.rpc("cc_is_admin")).data,
  });
  const navigate = useNavigate();
  const open = () => {
    // Admins: the Command Centre's Marketing section; members: the Marketing tab in their own view.
    const patch = admin.data
      ? { mode: "admin", tab: "mk-calendar" }
      : { mode: "team", teamTab: "marketing", previewId: null };
    try {
      const saved = JSON.parse(localStorage.getItem("cc.nav") ?? "{}") as Record<string, unknown>;
      localStorage.setItem("cc.nav", JSON.stringify({ ...saved, projectId: null, ...patch }));
    } catch {
      /* private window: it opens on the usual page */
    }
    void navigate({ to: "/command" });
  };
  return { has: !!level, open };
}

export function MarketingButton() {
  const { has, open } = useOpenMarketing();
  if (!has) return null;
  return (
    <Button variant="outline" size="sm" className="rounded-full" onClick={open}>
      <Megaphone className="size-4" /> Marketing calendar
    </Button>
  );
}
