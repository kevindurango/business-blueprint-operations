import type { SupabaseClient } from "@supabase/supabase-js";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/** Workflow id → the tiers of the event types using it (small / medium / big / plat). Null while loading, or
 *  before the cc_workflow_tiers function exists. */
export function useWorkflowTiers() {
  const q = useQuery({
    queryKey: ["cc-workflow-tiers"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await (supabase as unknown as SupabaseClient).rpc(
        "cc_workflow_tiers",
      );
      return error ? null : ((data ?? {}) as Record<string, string[]>);
    },
  });
  return q.data ?? null;
}

/** Whether an event project's events are only of these tiers (e.g. small events). */
export const onlyTiers = (
  tiers: Record<string, string[]> | null,
  p: { event?: unknown; workflow?: string | null },
  only: string[],
) => {
  if (!p.event || !p.workflow || !tiers) return false;
  const t = tiers[p.workflow];
  return !!t?.length && t.every((x) => only.includes(x));
};
