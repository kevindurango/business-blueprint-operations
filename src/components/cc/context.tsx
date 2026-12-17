import { createContext, useCallback, useContext, type ReactNode } from "react";
import { friendlyError } from "@/lib/friendly-error";
import { toast } from "sonner";
import type { Model } from "@/lib/cc/compute";
import type { Actor } from "@/lib/cc/data";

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

/** Run a save, show the outcome, and reload the data. Returns true on success. */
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

export function useRun() {
  const { refresh } = useCc();
  return useCallback(
    async (fn: () => Promise<unknown>, success?: string) => {
      try {
        await fn();
        if (success) toast.success(success);
        return true;
      } catch (e) {
        toast.error(friendlyError(e, "Couldn't save. Reload and try again."));
        return false;
      } finally {
        await refresh();
      }
    },
    [refresh],
  );
}
