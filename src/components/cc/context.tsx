import { createContext, useCallback, useContext, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { friendlyError } from "@/lib/friendly-error";
import { toast } from "sonner";
import type { Model } from "@/lib/cc/compute";
import { CC_QUERY_KEY, type Actor, type CcLoad, type CcPatch } from "@/lib/cc/data";

export type AdminTab =
  | "overview"
  | "people"
  | "projects"
  | "events"
  | "approve"
  | "setup-workflows"
  | "future"
  | "workload"
  | "team-list"
  | "roles"
  | "recurring"
  | "meetings"
  | "leave"
  | "mk-schedule"
  | "mk-submissions"
  | "mk-revisions"
  | "mk-calendar"
  | "mk-approvals"
  | "mk-campaigns"
  | "mk-access";

export interface Nav {
  mode: "admin" | "team";
  tab: AdminTab;
  personId: string | null;
  projectId: string | null;
  /** Admin previewing someone's worklist (team mode). */
  previewId: string | null;
  teamTab: "mine" | "team" | "meetings" | "marketing";
  /** Marketing content to open (from a notification or a link). */
  mkFocus?: string | null;
  /** Calendar event to open on the Events & workflows tab. */
  eventKey?: string | null;
}

export interface CcCtx {
  m: Model;
  actor: Actor;
  nav: Nav;
  go: (patch: Partial<Nav>) => void;
  refresh: () => Promise<unknown>;
}

const Ctx = createContext<CcCtx | null>(null);

export function CcProvider({ value, children }: { value: CcCtx; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCc() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useCc outside CcProvider");
  return v;
}

/** A confirmation with an Undo button (for a few seconds), and optionally a second action. */
export function undoToast(
  message: string,
  undo: () => void,
  extra?: { label: string; onClick: () => void },
) {
  toast.success(message, {
    duration: 7000,
    action: { label: "Undo", onClick: undo },
    ...(extra ? { cancel: { label: extra.label, onClick: extra.onClick } } : {}),
  });
}

/** Runs a save and shows the outcome. Returns true on success, as soon as the database has accepted it: the
 *  reload of the data runs in the background (the screen updates when it lands), so a save doesn't wait for a
 *  full reload. Pass `patch` to change the screen at once (undone if the save fails), or `wait` when the caller
 *  needs the reloaded data straight after. */
export function useRun() {
  const { refresh } = useCc();
  const qc = useQueryClient();
  return useCallback(
    async (
      fn: () => Promise<unknown>,
      success?: string,
      opts?: { patch?: CcPatch; wait?: boolean },
    ) => {
      const before = qc.getQueryData<CcLoad | null>(CC_QUERY_KEY);
      if (opts?.patch && before) {
        // Stop a reload that's under way from overwriting the change with older data.
        await qc.cancelQueries({ queryKey: CC_QUERY_KEY, exact: true });
        qc.setQueryData<CcLoad | null>(CC_QUERY_KEY, (d) => (d ? opts.patch!(d) : d));
      }
      try {
        await fn();
        if (success) toast.success(success);
        return true;
      } catch (e) {
        if (opts?.patch && before) qc.setQueryData(CC_QUERY_KEY, before);
        toast.error(friendlyError(e, "Couldn't save. Reload and try again."));
        return false;
      } finally {
        if (opts?.wait) await refresh();
        else void refresh();
      }
    },
    [refresh, qc],
  );
}
