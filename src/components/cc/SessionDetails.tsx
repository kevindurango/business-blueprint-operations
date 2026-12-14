import { useMemo } from "react";
import { Mic } from "lucide-react";
import { fmtDateYear } from "@/lib/cc/dates";
import { needsWorkflowDate, proposal, useEventData, type CalEvent } from "@/lib/cc/events";
import type { Project } from "@/lib/cc/types";
import { Card } from "./bits";
import { useCc } from "./context";

/** The event's sessions from the calendar (title, date and time, speaker, description), at the top of its project.
 *  Edited in the calendar; the speaker will link to the speaker database once it's added. */
export function SessionDetails({ pr }: { pr: Project }) {
  const { actor } = useCc();
  const q = useEventData(actor.isAdmin && pr.source === "workflow");
  const sessions = useMemo<CalEvent[]>(() => {
    const data = q.data;
    if (!data?.ref || pr.source !== "workflow") return [];
    const key = pr.id.replace(/^wf-/, "");
    const from = pr.start ?? "";
    const to = pr.target ?? "9999";
    // Calendar events (around the project's dates) whose project is this one.
    const out: CalEvent[] = [];
    for (const e of data.calendar) {
      if (
        e.start < from.slice(0, 7) ||
        e.start > to ||
        (!needsWorkflowDate(e) && e.key !== pr.event?.key)
      )
        continue;
      const p = proposal(data.ref, data.settings, data.calendar, e);
      if (p?.key === key || e.key === pr.event?.key) out.push(e);
    }
    return out.sort((a, b) => a.start.localeCompare(b.start));
  }, [q.data, pr]);
  if (!sessions.length) return null;
  return (
    <Card className="mt-4">
      <h3 className="font-semibold">
        {sessions.length === 1 ? "Session" : `Sessions (${sessions.length})`}
        <span className="ml-2 text-xs font-normal text-muted-foreground">
          from the calendar · edit them there
        </span>
      </h3>
      <ul className="mt-2 divide-y divide-border">
        {sessions.map((s) => (
          <li key={s.key} className="py-2 text-sm">
            <div className="font-medium">{s.title}</div>
            <div className="text-xs text-muted-foreground">
              {fmtDateYear(s.start)}
              {s.end && s.end !== s.start ? ` – ${fmtDateYear(s.end)}` : ""}
              {s.time && !/^all days?$/i.test(s.time) ? ` · ${s.time}` : ""}
              {s.location ? ` · ${s.location}` : ""}
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-xs">
              <Mic className="size-3.5 text-muted-foreground" aria-hidden />
              {s.speaker ? (
                <span>Speaker: {s.speaker}</span>
              ) : (
                <span className="text-[var(--bb-warn-ink)]">
                  No speaker yet (add it on the calendar event)
                </span>
              )}
            </div>
            {s.description && (
              <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">
                {s.description}
              </p>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
