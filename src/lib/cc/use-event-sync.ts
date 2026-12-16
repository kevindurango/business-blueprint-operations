// Runs the calendar → event projects sync (automatic tasks, moved and cancelled events) for Command Centre admins:
// when the calendar's events have changed since the last run, or at most every 10 minutes otherwise (remembered
// across page loads in this browser, so opening pages doesn't re-run it each time). One run at a time per tab.
import { useEffect, useState, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { Actor } from "./data";
import { plural } from "./dates";

let running = false;
const KEY = "bb.eventSync";
/** When this browser last ran the sync, and the calendar it ran against (kept across page loads). */
function lastSync(): { at: number; sig: string | null } {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}") as { at?: number; sig?: string | null };
    return { at: typeof v.at === "number" ? v.at : 0, sig: v.sig ?? null };
  } catch {
    return { at: 0, sig: null };
  }
}
function saveSync(at: number, sig: string | null) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ at, sig }));
  } catch {
    /* private window: it just runs a little more often */
  }
}
/** Short fingerprint of the calendar (so a long event list isn't stored). */
function hash(s: string) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `${s.length}:${h >>> 0}`;
}
// Whether a sync is running, for the "Updating tasks from the calendar…" note.
const listeners = new Set<() => void>();
function setRunning(on: boolean) {
  running = on;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** True while the calendar sync runs (after a short delay, so a quick check doesn't flash the note). */
export function useSyncRunning(delayMs = 1500) {
  const on = useSyncExternalStore(
    subscribe,
    () => running,
    () => false,
  );
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!on) {
      setShown(false);
      return;
    }
    const t = setTimeout(() => setShown(true), delayMs);
    return () => clearTimeout(t);
  }, [on, delayMs]);
  return shown;
}
const MIN_GAP_MS = 10 * 60_000;

/** `actor`: who's signed in (null until known; only admins sync). `trigger`: changes when calendar events change. */
export function useEventSync(actor: Actor | null, trigger?: unknown) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!actor?.isAdmin || running) return;
    // The calendar's events haven't loaded yet: wait for them rather than syncing against nothing.
    if (trigger === "") return;
    const sig = typeof trigger === "string" ? hash(trigger) : null;
    const last = lastSync();
    const changed = sig !== null && sig !== last.sig;
    // Nothing new: the calendar is as it was at the last run, and that was recent.
    if (!changed && Date.now() - last.at < MIN_GAP_MS) return;
    // Calendar edits come in bursts: wait a moment so one run covers them.
    const wait = changed && last.at ? Math.max(0, last.at + 5_000 - Date.now()) : 0;
    const timer = setTimeout(() => {
      if (running) return;
      setRunning(true);
      saveSync(Date.now(), sig ?? last.sig);
      // The sync's code (events, workflows, task building) is only downloaded when a sync runs.
      Promise.all([import("./event-actions"), import("./data"), import("./events")])
        .then(async ([{ syncEventWorkflows }, { CC_QUERY_KEY }, { EVENTS_QUERY_KEY }]) => ({
          r: await syncEventWorkflows(actor),
          CC_QUERY_KEY,
          EVENTS_QUERY_KEY,
        }))
        .then(async ({ r, CC_QUERY_KEY, EVENTS_QUERY_KEY }) => {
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
        .finally(() => setRunning(false));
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
