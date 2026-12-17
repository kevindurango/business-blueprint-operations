// The signed-in person's Marketing level, kept apart from the rest of Marketing's data so the calendar page and the
// sidebar can check it without downloading Marketing.
import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as unknown as SupabaseClient;
const MK_LEVEL_KEY = ["marketing-level"] as const;

export type MkLevel = "manager" | "member" | "approver" | "editor" | "scheduler";

/** The signed-in person's Marketing level (null: no access). */
export function useMarketingLevel(enabled = true) {
  return useQuery({
    queryKey: MK_LEVEL_KEY,
    enabled,
    staleTime: 60_000,
    queryFn: async () => {
      const r = await db.rpc("marketing_level");
      // Before the Marketing SQL is run, the function doesn't exist: treat it as no access.
      if (r.error) return null;
      return (r.data as MkLevel | null) ?? null;
    },
  });
}

/** How many uploads wait in the Schedule queue, and how many were sent back for changes: for the tab counts.
 *  Two count-only queries (no rows downloaded), refreshed every minute. */
export function useMarketingCounts(enabled: boolean) {
  return useQuery({
    queryKey: ["marketing", "tab-counts"],
    enabled,
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async () => {
      const count = async (status: string) => {
        const r = await db
          .from("marketing_content")
          .select("id", { count: "exact", head: true })
          .eq("status", status)
          .not("uploaded_by", "is", null);
        return r.error ? 0 : (r.count ?? 0);
      };
      const [queue, revisions] = await Promise.all([
        count("ready_to_schedule"),
        count("revisions_required"),
      ]);
      return { queue, revisions };
    },
  });
}
