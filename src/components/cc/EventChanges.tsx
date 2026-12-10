import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { fmtDate, fmtDateYear, plural } from "@/lib/cc/dates";
import { firstName } from "@/lib/cc/compute";
import * as ev from "@/lib/cc/event-actions";
import { EVENTS_QUERY_KEY, eventChange, useEventData, type EventChange } from "@/lib/cc/events";
import { leaveByPerson } from "@/lib/cc/schedule";
import { Card, CountBadge } from "./bits";
import { useCc, useRun } from "./context";

/** Event projects whose calendar event moved, was renamed or was removed (null while loading). */
export function useEventChanges(projectId?: string) {
  const { m, actor } = useCc();
  const q = useEventData(actor.isAdmin);
  if (!actor.isAdmin || !q.data) return null;
  const byKey = new Map(q.data.calendar.map((e) => [e.key, e]));
  const leave = leaveByPerson(q.data.leave, m.people);
  return m.projects
    .filter(
      (p) =>
        (!projectId || p.id === projectId) &&
        p.event &&
        p.status !== "completed" &&
        p.status !== "cancelled",
    )
    .map((p) => eventChange(p, m.data.tasks, byKey, leave))
    .filter((c): c is EventChange => !!c);
}

/** Calendar events that moved, were renamed or were removed since their project was created.
 *  Nothing changes until an admin chooses what to do. */
export function EventChanges({ projectId }: { projectId?: string }) {
  const { go } = useCc();
  const changes = useEventChanges(projectId);
  if (!changes?.length) return null;
  return (
    <div id="cc-event-changes" className="mt-10 scroll-mt-4 space-y-3">
      <h2 className="font-display text-xl font-semibold tracking-tight">
        Event changes to review
        <CountBadge n={changes.length} />
      </h2>
      {changes.map((c) => (
        <ChangeCard
          key={c.project.id}
          c={c}
          showProject={!projectId}
          onOpen={() => go({ tab: "projects", projectId: c.project.id })}
        />
      ))}
    </div>
  );
}

function ChangeCard({
  c,
  showProject,
  onOpen,
}: {
  c: EventChange;
  showProject: boolean;
  onOpen: () => void;
}) {
  const { m, actor } = useCc();
  const run = useRun();
  const qc = useQueryClient();
  const act = (fn: () => Promise<unknown>, msg: string) =>
    run(fn, msg).then(() => qc.invalidateQueries({ queryKey: EVENTS_QUERY_KEY }));
  const range = (s: string, e: string | null) =>
    `${fmtDateYear(s)}${e && e !== s ? ` – ${fmtDateYear(e)}` : ""}`;
  return (
    <Card className="border-amber-300 bg-amber-50/60 dark:bg-amber-950/20">
      {showProject && (
        <button
          type="button"
          className="text-sm font-semibold underline underline-offset-2"
          onClick={onOpen}
        >
          {c.project.name}
        </button>
      )}
      {c.kind === "removed" ? (
        <>
          <p className="mt-1 text-sm">
            The calendar event <span className="font-medium">{c.from.title}</span> (
            {range(c.from.start, c.from.end)}) is no longer in the calendar.
          </p>
          <p className="text-xs text-muted-foreground">
            Nothing is deleted either way: completed work, notes and history stay.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() =>
                void act(() => ev.holdForRemovedEvent(actor, c, true), "Project put on hold")
              }
            >
              Put the project on hold
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void act(() => ev.holdForRemovedEvent(actor, c, false), "Kept active")}
            >
              Keep it active
            </Button>
          </div>
        </>
      ) : c.kind === "renamed" ? (
        <>
          <p className="mt-1 text-sm">
            The calendar event was renamed from <span className="font-medium">{c.from.title}</span>{" "}
            to <span className="font-medium">{c.to!.title}</span>. Dates are unchanged.
          </p>
          <Button
            size="sm"
            className="mt-2"
            onClick={() =>
              void act(() => ev.acknowledgeEventChange(actor, c), "Event details updated")
            }
          >
            Update the event details
          </Button>
        </>
      ) : (
        <>
          <p className="mt-1 text-sm">
            <span className="font-medium">{c.to!.title}</span> moved from{" "}
            {range(c.from.start, c.from.end)} to {range(c.to!.start, c.to!.end)}.
          </p>
          {c.recalc.length > 0 ? (
            <>
              <p className="mt-1 text-sm">
                {plural(c.recalc.length, "open task")} would get a new due date:
              </p>
              <ul className="mt-1 max-h-48 list-disc overflow-auto pl-5 text-sm">
                {c.recalc.map((r) => (
                  <li key={r.task.id}>
                    {r.task.title}: {r.from ? fmtDate(r.from) : "no date"} →{" "}
                    {r.to ? fmtDate(r.to) : "date to confirm"}
                    {r.to && r.to < m.now && " (already past)"}
                    {r.leave?.leave &&
                      r.rule &&
                      ` (brought forward from ${fmtDate(r.rule)}: on leave)`}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">
              No open task dates depend on the event dates.
            </p>
          )}
          {c.flagged.length > 0 && (
            <p className="mt-1 text-xs text-muted-foreground">
              Left as they are: {plural(c.flagged.length, "task")} with an agreed revised target or
              no date rule (
              {c.flagged
                .slice(0, 3)
                .map((t) => t.title)
                .join("; ")}
              {c.flagged.length > 3 ? "…" : ""}). Done tasks are never changed.
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() =>
                void act(
                  () =>
                    ev.applyEventChange(
                      actor,
                      c,
                      m.data.tasks,
                      (id) => firstName(m.person(id)) || "The assignee",
                    ),
                  "Dates recalculated",
                )
              }
            >
              Apply the new dates
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                void act(() => ev.acknowledgeEventChange(actor, c), "Noted; task dates kept")
              }
            >
              Keep the current dates
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}
