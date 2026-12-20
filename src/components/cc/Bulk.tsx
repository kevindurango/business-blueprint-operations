import { cn } from "@/lib/utils";
// Selecting several tasks at once (admins) and acting on them together: mark done, confirm not done,
// reassign, or change the date. Each change is saved like a single edit, so every task keeps its history.
import { useQueryClient } from "@tanstack/react-query";
import { CC_QUERY_KEY, patchTasks, statusPatch, type CcLoad, type CcPatch } from "@/lib/cc/data";
import { confirmAction } from "@/components/ConfirmHost";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { fmtDate, plural } from "@/lib/cc/dates";
import * as act from "@/lib/cc/data";
import type { Task } from "@/lib/cc/types";
import { fieldClass, compactFieldClass } from "./bits";
import { useCc } from "./context";

interface Selection {
  ids: Set<string>;
  toggle: (id: string) => void;
  clear: () => void;
}
const SelCtx = createContext<Selection | null>(null);

export function SelectionProvider({ children }: { children: ReactNode }) {
  const [ids, setIds] = useState<Set<string>>(new Set());
  const value = useMemo<Selection>(
    () => ({
      ids,
      toggle: (id) =>
        setIds((cur) => {
          const next = new Set(cur);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        }),
      clear: () => setIds(new Set()),
    }),
    [ids],
  );
  return <SelCtx.Provider value={value}>{children}</SelCtx.Provider>;
}

/** Null outside admin mode (no selecting there). */
export const useSelection = () => useContext(SelCtx);

/** The bar along the bottom of the screen while tasks are selected. */
export function BulkBar() {
  const sel = useSelection();
  const { m, actor, refresh } = useCc();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [who, setWho] = useState("");
  const [date, setDate] = useState("");
  if (!sel || !sel.ids.size) return null;
  const tasks = [...sel.ids]
    .map((id) => m.data.tasks.find((t) => t.id === id))
    .filter((t): t is Task => !!t);
  const toConfirm = tasks.filter((t) => t.needs_confirmation && t.status !== "done");

  /** `ask` is the question shown before changing more than one task (there's no undo for bulk changes). */
  const apply = async (
    label: string,
    list: Task[],
    fn: (t: Task) => Promise<unknown>,
    ask: string,
    /** The change to show at once (before the database has answered). */
    patch?: CcPatch,
  ) => {
    if (!list.length) return;
    if (
      list.length > 1 &&
      !(await confirmAction({
        title: ask,
        description: `This changes ${plural(list.length, "task")} at once and can't be undone in one step.`,
        confirm: "Apply to all",
      }))
    )
      return;
    setBusy(true);
    if (patch) {
      await qc.cancelQueries({ queryKey: CC_QUERY_KEY, exact: true });
      qc.setQueryData<CcLoad | null>(CC_QUERY_KEY, (d) => (d ? patch(d) : d));
    }
    let ok = 0;
    const failed: string[] = [];
    // Six at a time rather than one after another.
    for (let i = 0; i < list.length; i += 6) {
      const results = await Promise.allSettled(list.slice(i, i + 6).map((t) => fn(t)));
      results.forEach((r, j) => {
        if (r.status === "fulfilled") ok += 1;
        else
          failed.push(
            `${list[i + j].title.slice(0, 40)}: ${r.reason instanceof Error ? r.reason.message : "couldn't save"}`,
          );
      });
    }
    // The reload replaces the on-screen change with the real data (and undoes it where a save failed).
    void refresh();
    setBusy(false);
    if (ok) toast.success(`${label}: ${plural(ok, "task")}`);
    if (failed.length) toast.error(`${plural(failed.length, "task")} not changed. ${failed[0]}`);
    else sel.clear();
  };

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 px-4 py-3 shadow-[0_-4px_16px_rgba(0,37,76,0.08)] backdrop-blur">
      <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-2">
        <span className="mr-2 text-sm font-semibold">{plural(tasks.length, "task")} selected</span>
        <Button
          size="sm"
          disabled={busy}
          onClick={() =>
            void apply(
              "Marked done",
              tasks.filter((t) => t.status !== "done" && !m.isMain(t)),
              (t) => act.setStatus(t.id, "done"),
              `Mark ${plural(tasks.filter((t) => t.status !== "done" && !m.isMain(t)).length, "task")} done?`,
              statusPatch(
                tasks.filter((t) => t.status !== "done" && !m.isMain(t)).map((t) => t.id),
                "done",
              ),
            )
          }
        >
          Mark done
        </Button>
        {toConfirm.length > 0 && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            title="The original date has passed and the work isn't done: count it as overdue"
            onClick={() =>
              void apply(
                "Confirmed not done",
                toConfirm,
                (t) =>
                  act.updateTask(
                    actor,
                    t.id,
                    { needs_confirmation: false },
                    "Confirmed not done: now overdue against the original date",
                  ),
                `Confirm ${plural(toConfirm.length, "task")} as not done?`,
                patchTasks(
                  toConfirm.map((t) => t.id),
                  { needs_confirmation: false },
                ),
              )
            }
          >
            Confirm not done ({toConfirm.length})
          </Button>
        )}
        <span className="flex items-center gap-1">
          <select
            className={cn(compactFieldClass, "w-44")}
            aria-label="Reassign selected tasks to"
            value={who}
            onChange={(e) => setWho(e.target.value)}
          >
            <option value="">Reassign to…</option>
            <option value="none">Unassigned</option>
            {m.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !who}
            onClick={() => {
              const to = who === "none" ? null : who;
              const toName = m.person(to)?.name ?? "Unassigned";
              void apply(
                `Reassigned to ${toName}`,
                tasks,
                (t) =>
                  act.updateTask(
                    actor,
                    t.id,
                    { person_id: to },
                    `Reassigned from ${m.person(t.person_id)?.name ?? "Unassigned"} to ${toName}`,
                  ),
                `Reassign ${plural(tasks.length, "task")} to ${toName}?`,
                patchTasks(
                  tasks.map((t) => t.id),
                  { person_id: to },
                ),
              ).then(() => setWho(""));
            }}
          >
            Apply
          </Button>
        </span>
        <span className="flex items-center gap-1">
          <input
            type="date"
            className={cn(compactFieldClass, "w-40")}
            aria-label="New date for selected tasks"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !date}
            title="Workflow tasks keep their original date and get this as a revised target"
            onClick={() =>
              void apply(
                `Date set to ${fmtDate(date)}`,
                tasks,
                (t) =>
                  t.original_due !== null
                    ? act.updateTask(
                        actor,
                        t.id,
                        { revised_due: date, revised_by: actor.byLabel },
                        `Revised target set to ${fmtDate(date)} (original due ${t.original_due ? fmtDate(t.original_due) : "none"} kept)`,
                      )
                    : act.updateTask(
                        actor,
                        t.id,
                        { due: date },
                        `Due date changed to ${fmtDate(date)}`,
                      ),
                `Set ${plural(tasks.length, "task")} to ${fmtDate(date)}?`,
                patchTasks(
                  tasks.map((t) => t.id),
                  (t) => (t.original_due !== null ? { revised_due: date } : { due: date }),
                ),
              ).then(() => setDate(""))
            }
          >
            Change date
          </Button>
        </span>
        <Button size="sm" variant="ghost" className="ml-auto" disabled={busy} onClick={sel.clear}>
          Clear selection
        </Button>
      </div>
    </div>
  );
}
