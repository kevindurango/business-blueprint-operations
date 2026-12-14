// Runs the calendar → event projects sync (automatic tasks, moved and cancelled events) for Command Centre admins:
// when the Command Centre or the calendar opens, and again after calendar events change. Throttled, and only one
// run at a time per browser tab.
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { CC_QUERY_KEY, type Actor } from "./data";
import { syncEventWorkflows } from "./event-actions";
import { EVENTS_QUERY_KEY } from "./events";
import { plural } from "./dates";

let running = false;
let lastRun = 0;
const MIN_GAP_MS = 60_000;

/** `actor`: who's signed in (null until known; only admins sync). `trigger`: changes when calendar events change. */
export function useEventSync(actor: Actor | null, trigger?: unknown) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!actor?.isAdmin || running) return;
    const wait = Math.max(0, lastRun + (trigger === undefined ? MIN_GAP_MS : 5_000) - Date.now());
    const timer = setTimeout(() => {
      if (running) return;
      running = true;
      lastRun = Date.now();
      syncEventWorkflows(actor)
        .then(async (r) => {
          const parts = [
            r.created.length &&
              `${plural(r.created.length, "event project")} created with their tasks`,
            r.added && `${plural(r.added, "task")} added (new sessions or new workflow steps)`,
            r.moved.length && `${plural(r.moved.length, "event")} moved (task dates moved too)`,
            r.cancelled.length &&
              `${plural(r.cancelled.length, "event")} cancelled (open tasks cancelled)`,
          ].filter(Boolean);
          if (parts.length) {
            toast.success(`Calendar sync: ${parts.join(" · ")}`);
            await Promise.all([
              qc.invalidateQueries({ queryKey: EVENTS_QUERY_KEY }),
              qc.invalidateQueries({ queryKey: CC_QUERY_KEY }),
            ]);
          }
        })
        .catch((e) => console.error("Calendar sync failed", e))
        .finally(() => {
          running = false;
        });
    }, wait);
    return () => clearTimeout(timer);
  }, [actor?.isAdmin, actor?.byLabel, trigger, qc]);
}

/** For pages outside the Command Centre (the calendar): an admin actor when the signed-in person is a Command
 *  Centre admin, else null. */
export async function ccAdminActor(): Promise<Actor | null> {
  // The Command Centre's functions aren't in the generated types (same as the rest of lib/cc).
  const db = supabase as unknown as SupabaseClient;
  const [admin, label] = await Promise.all([db.rpc("cc_is_admin"), db.rpc("cc_by_label")]);
  if (admin.error || !admin.data) return null;
  return { isAdmin: true, byLabel: (label.data as string) || "Admin", onBehalfOf: null };
}
