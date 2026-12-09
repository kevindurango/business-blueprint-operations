// Repeating tasks: a rule (what, who, how often) that creates ordinary tasks ahead of each due date.
// The database does the creating (cc_generate_recurring); this file reads and edits the rules.

import type { SupabaseClient } from "@supabase/supabase-js";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Actor } from "./data";

// The Command Centre tables aren't in the generated types (same approach as data.ts).
const db = supabase as unknown as SupabaseClient;

export type Cadence = "daily" | "weekly" | "biweekly" | "monthly" | "annual";
export const CADENCES: [Cadence, string][] = [
  ["daily", "Daily (weekdays)"],
  ["weekly", "Weekly"],
  ["biweekly", "Biweekly (every 2 weeks)"],
  ["monthly", "Monthly"],
  ["annual", "Annually"],
];
export const cadenceLabel = (c: Cadence) => CADENCES.find(([id]) => id === c)?.[1] ?? c;

export interface Recurring {
  id: string;
  title: string;
  description: string;
  role_id: string | null;
  person_id: string | null;
  project_id: string | null;
  priority: "critical" | "high" | "normal" | "low";
  cadence: Cadence;
  anchor: string;
  lead_days: number;
  active: boolean;
  created_by: string;
}
export interface RoleLite {
  id: string;
  title: string;
  person_id: string | null;
  active: boolean;
}

export const RECURRING_QUERY_KEY = ["command-centre-recurring"] as const;

export function useRecurring(enabled: boolean) {
  return useQuery({
    queryKey: RECURRING_QUERY_KEY,
    enabled,
    queryFn: async () => {
      const [rules, roles] = await Promise.all([
        db.from("cc_recurring").select("*").order("title"),
        db.from("cc_roles").select("id,title,person_id,active").order("sort").order("title"),
      ]);
      // Until the migration has run there's no table: show an empty list rather than an error.
      return {
        ready: !rules.error,
        rules: (rules.data ?? []) as Recurring[],
        roles: (roles.data ?? []) as RoleLite[],
      };
    },
  });
}

/** Creates any upcoming repeats that are due to appear. Harmless before the migration has run. */
export async function generateRecurring() {
  await db.rpc("cc_generate_recurring");
}

function check(res: { error: { message: string } | null }) {
  if (res.error) throw new Error(res.error.message);
}

export async function saveRecurring(
  a: Actor,
  id: string | null,
  fields: Partial<Omit<Recurring, "id" | "created_by">>,
) {
  if (id)
    check(
      await db
        .from("cc_recurring")
        .update({ ...fields, updated_at: new Date().toISOString() })
        .eq("id", id),
    );
  else check(await db.from("cc_recurring").insert({ ...fields, created_by: a.byLabel }));
  await generateRecurring();
}

/** Stops a repeat for good. Tasks it already created stay as they are. */
export async function deleteRecurring(id: string) {
  check(await db.from("cc_recurring").delete().eq("id", id));
}

/** "Weekly · due 5 days before" */
export const repeatText = (r: Pick<Recurring, "cadence" | "lead_days">) =>
  `${cadenceLabel(r.cadence)}${r.lead_days ? ` · due ${r.lead_days} day${r.lead_days === 1 ? "" : "s"} before` : ""}`;
