import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { fmtDate, plural } from "@/lib/cc/dates";
import * as ev from "@/lib/cc/event-actions";
import { firstName } from "@/lib/cc/compute";
import { EVENTS_QUERY_KEY, eventsWaiting, roleInfo, useEventData } from "@/lib/cc/events";
import { leaveByPerson } from "@/lib/cc/schedule";
import { Section } from "./bits";
import { useEventChanges } from "./EventChanges";
import { useCc, useRun } from "./context";

/** Upcoming calendar events with a workflow that haven't been approved yet (null while loading). */
export function useEventsWaiting(horizonDays = 180) {
  const { m, actor } = useCc();
  const q = useEventData(actor.isAdmin);
  if (!actor.isAdmin || !q.data?.ref) return null;
  return eventsWaiting(
    q.data,
    roleInfo(
      q.data,
      m.people.map((p) => p.id),
    ),
    horizonDays,
  );
}

/** New calendar events whose workflow is ready: each step already assigned by role. One click approves. */
export function EventsWaiting({
  all = false,
  horizonDays = 180,
  title = "Big events ready to approve",
}: {
  all?: boolean;
  /** How far ahead to look (days). */
  horizonDays?: number;
  title?: string;
}) {
  const { m, actor, go } = useCc();
  const [showAll, setShowAll] = useState(all);
  const run = useRun();
  const qc = useQueryClient();
  const q = useEventData(actor.isAdmin);
  const waiting = useEventsWaiting(horizonDays);
  if (!waiting?.length || !q.data?.ref) return null;
  const data = q.data;
  const ref = data.ref!;
  const shown = showAll ? waiting : waiting.slice(0, 3);
  return (
    <Section
      id="cc-events-waiting"
      title={title}
      count={waiting.length}
      description="Big events from the calendar. Steps are already assigned by role; nothing reaches the team until you approve."
    >
      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-[var(--bb-aqua)]/50 bg-card ">
        {shown.map((p) => {
          const tasks = p.stages.flatMap((s) => s.tasks);
          const assigned = tasks.filter((t) => t.defaultOwner).length;
          const people = new Set(tasks.map((t) => t.defaultOwner).filter(Boolean)).size;
          const past = tasks.filter((t) => t.past).length;
          return (
            <li key={p.key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="font-medium">{p.name}</div>
                <p className="text-xs text-muted-foreground">
                  {p.wf.label} workflow · starts {fmtDate(p.sessions[0].start)} ·{" "}
                  {plural(tasks.length, "task")}, {assigned} assigned by role to{" "}
                  {plural(people, "person", "people")}
                  {assigned < tasks.length ? ` · ${tasks.length - assigned} unassigned` : ""}
                  {past ? ` · ${past} already past their date` : ""}
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={() =>
                    void run(async () => {
                      await ev.approveWithRoles(
                        actor,
                        ref,
                        p,
                        m.data.myPersonId,
                        leaveByPerson(data.leave, m.people),
                        (id) => firstName(m.person(id)) || "The assignee",
                      );
                      await qc.invalidateQueries({ queryKey: EVENTS_QUERY_KEY });
                    }, `Approved: ${p.name}`)
                  }
                >
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => go({ tab: "events", eventKey: p.event.key })}
                >
                  Review first
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {waiting.length > 3 && (
        <Button size="sm" variant="ghost" className="mt-2" onClick={() => setShowAll(!showAll)}>
          {showAll ? "Show fewer" : `Show all ${waiting.length}`}
        </Button>
      )}
    </Section>
  );
}

/** To approve, when there's nothing to approve and no calendar change to check. */
export function EventsWaitingEmpty() {
  const waiting = useEventsWaiting();
  const changes = useEventChanges();
  if (waiting === null || changes === null || waiting.length || changes.length) return null;
  return (
    <p className="mt-6 rounded-2xl bg-card p-5 text-sm text-muted-foreground shadow-[0_10px_30px_rgba(0,37,76,0.08)]">
      Nothing to approve. Big events appear here once they're in the calendar.
    </p>
  );
}
