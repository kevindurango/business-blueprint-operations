// Other ways to see a project's tasks: a board (drag between statuses) and a week-by-week timeline.
import { useState, type DragEvent } from "react";
import { cn } from "@/lib/utils";
import { addDays, fmtDate } from "@/lib/cc/dates";
import { firstName, isOpen, late } from "@/lib/cc/compute";
import * as act from "@/lib/cc/data";
import { statusPatch } from "@/lib/cc/data";
import { STATUS_LABEL, type Milestone, type Task, type TaskStatus } from "@/lib/cc/types";
import { DuePill, Pill } from "./bits";
import { useCc, useRun, undoToast } from "./context";

const COLUMNS: TaskStatus[] = ["not_started", "in_progress", "blocked", "done"];
const COLUMN_TONE: Record<TaskStatus, string> = {
  not_started: "border-t-slate-300",
  in_progress: "border-t-[var(--bb-aqua)]",
  blocked: "border-t-[var(--bb-orange-deep)]",
  done: "border-t-[var(--bb-green)]",
};

// ---------------- Board ----------------

export function ProjectBoard({ tasks }: { tasks: Task[] }) {
  const { m, actor } = useCc();
  const run = useRun();
  const [over, setOver] = useState<TaskStatus | null>(null);
  const [showDone, setShowDone] = useState(false);
  const me = m.data.myPersonId;
  const work = tasks.filter((t) => !m.isMain(t));
  // Same rules as the task's own buttons: your own task (or any, for an admin); locked tasks and
  // missing evidence stop the team, not admins (whose change is recorded as an override).
  const canMove = (t: Task) => actor.isAdmin || (t.person_id === me && !t.restricted);
  const blockedReason = (t: Task, to: TaskStatus) => {
    if (!canMove(t)) return "Only the assignee or an admin can change this task.";
    if (to !== "not_started" && m.isLocked(t) && !actor.isAdmin)
      return "This task is waiting for a previous step or a confirmation.";
    if (to === "done" && t.evidence && !m.hasEvidence(t) && !actor.isAdmin)
      return "Add the required evidence first (open the task in the list).";
    return null;
  };
  const move = (t: Task, to: TaskStatus) => {
    if (t.status === to) return;
    const why = blockedReason(t, to);
    if (why) return void run(() => Promise.reject(new Error(why)));
    let reason = "";
    if (to === "blocked") {
      reason = window.prompt(`What's blocking "${t.title}"?`)?.trim() ?? "";
      if (!reason) return;
    }
    void run(() => act.setStatus(t.id, to, reason), undefined, {
      patch: statusPatch(t.id, to, reason),
    }).then(
      (ok) =>
        ok &&
        undoToast(
          `Moved to ${STATUS_LABEL[to]}`,
          () =>
            void run(() => act.setStatus(t.id, t.status, t.blocked_reason ?? ""), "Undone", {
              patch: statusPatch(t.id, t.status, t.blocked_reason ?? ""),
            }),
        ),
    );
  };
  const onDrop = (to: TaskStatus) => (e: DragEvent) => {
    e.preventDefault();
    setOver(null);
    const t = work.find((x) => x.id === e.dataTransfer.getData("text/task-id"));
    if (t) move(t, to);
  };

  return (
    <div className="-mx-1 overflow-x-auto px-1 pb-2">
      <div className="grid min-w-[880px] grid-cols-4 gap-3">
        {COLUMNS.map((col) => {
          const list = work
            .filter((t) => t.status === col)
            // A fixed order (due date, then title), so cards never swap places when the data refreshes.
            .sort(
              (a, b) =>
                (a.due ?? "9999").localeCompare(b.due ?? "9999") ||
                a.title.localeCompare(b.title) ||
                a.id.localeCompare(b.id),
            );
          const visible = col === "done" && !showDone ? list.slice(-6) : list;
          return (
            <div
              key={col}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(col);
              }}
              onDragLeave={() => setOver((o) => (o === col ? null : o))}
              onDrop={onDrop(col)}
              className={cn(
                "min-h-40 rounded-xl border border-t-4 border-border bg-muted/30 p-2 transition-colors",
                COLUMN_TONE[col],
                over === col && "bg-[var(--bb-aqua)]/10 ring-2 ring-[var(--bb-aqua)]",
              )}
            >
              <div className="mb-2 flex items-center justify-between px-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {STATUS_LABEL[col]}
                </span>
                <span className="rounded-full bg-background px-2 text-xs tabular-nums text-muted-foreground">
                  {list.length}
                </span>
              </div>
              <ul className="space-y-2">
                {visible.map((t) => {
                  const locked = m.isLocked(t);
                  const movable = canMove(t);
                  return (
                    <li
                      key={t.id}
                      draggable={movable}
                      onDragStart={(e) => {
                        e.dataTransfer.setData("text/task-id", t.id);
                        e.dataTransfer.effectAllowed = "move";
                      }}
                      className={cn(
                        "rounded-lg border border-border bg-card p-2.5 text-sm shadow-sm",
                        movable && "cursor-grab active:cursor-grabbing",
                        late(t) &&
                          !t.needs_confirmation &&
                          "border-l-4 border-l-[var(--bb-orange-deep)]",
                        locked && "opacity-70",
                      )}
                    >
                      <div
                        className={cn(
                          "font-medium leading-snug",
                          t.status === "done" && "line-through",
                        )}
                      >
                        {locked && "🔒 "}
                        {t.title}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1">
                        {(t.due || t.status === "done") && <DuePill t={t} text={m.dueText(t)} />}
                        {t.restricted && <Pill className="cc-tone-mgmt">Mgmt only</Pill>}
                      </div>
                      <div className="mt-1.5 flex items-center justify-between gap-2">
                        <span className="truncate text-xs text-muted-foreground">
                          {m.person(t.person_id)?.name ?? "Unassigned"}
                        </span>
                        {movable && (
                          // Keyboard and touch: the same move without dragging.
                          <select
                            aria-label={`Move ${t.title}`}
                            className="h-6 rounded border border-border bg-background px-1 text-[11px]"
                            value={t.status}
                            onChange={(e) => move(t, e.target.value as TaskStatus)}
                          >
                            {COLUMNS.map((c) => (
                              <option key={c} value={c}>
                                {STATUS_LABEL[c]}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {col === "done" && list.length > 6 && (
                <button
                  type="button"
                  className="mt-2 w-full text-center text-xs font-medium text-primary hover:underline"
                  onClick={() => setShowDone(!showDone)}
                >
                  {showDone ? "Show fewer" : `Show all ${list.length}`}
                </button>
              )}
              {!list.length && (
                <p className="px-1 py-6 text-center text-xs text-muted-foreground">
                  Drop tasks here
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------- Timeline ----------------

const DAY_PX = 12; // one week = 84px
const toUtc = (d: string) => Date.parse(d.slice(0, 10) + "T00:00:00Z");
const daysBetween = (a: string, b: string) => Math.round((toUtc(b) - toUtc(a)) / 864e5);
const mondayOf = (d: string) => addDays(d, -((new Date(toUtc(d)).getUTCDay() + 6) % 7));

export function ProjectTimeline({
  tasks,
  milestones,
  start,
  target,
}: {
  tasks: Task[];
  milestones: Milestone[];
  start: string | null;
  target: string | null;
}) {
  const { m } = useCc();
  const work = tasks.filter((t) => !m.isMain(t) && t.due);
  const dates = [
    start,
    target,
    m.now,
    ...work.map((t) => t.due!),
    ...milestones.flatMap((x) => [x.work_start, x.planned_start, x.due]),
  ].filter((d): d is string => !!d);
  if (!work.length && !milestones.some((x) => x.due))
    return (
      <p className="text-sm text-muted-foreground">No dated tasks or milestones to show yet.</p>
    );
  const first = mondayOf(dates.sort()[0]);
  const last = dates.sort()[dates.length - 1];
  const weeks = Math.max(4, Math.ceil((daysBetween(first, last) + 1) / 7) + 1);
  const width = weeks * 7 * DAY_PX;
  const x = (d: string) => daysBetween(first, d) * DAY_PX;
  const todayX = x(m.now) + DAY_PX / 2;

  const groups: { ms: Milestone | null; ts: Task[] }[] = [
    ...milestones.map((ms) => ({ ms, ts: work.filter((t) => t.milestone_id === ms.id) })),
    {
      ms: null,
      ts: work.filter((t) => !t.milestone_id || !milestones.some((x) => x.id === t.milestone_id)),
    },
  ].filter((g) => g.ms?.due || g.ts.length);

  const dot = (t: Task) =>
    t.status === "done"
      ? "bg-[var(--bb-green)]"
      : late(t) && !t.needs_confirmation
        ? "bg-[var(--bb-orange-deep)]"
        : late(t)
          ? "bg-[var(--bb-orange-light)]"
          : m.isLocked(t)
            ? "bg-slate-400"
            : t.status === "in_progress"
              ? "bg-[var(--bb-aqua)]"
              : "bg-[var(--bb-blue)]";

  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
        {[
          ["bg-[var(--bb-blue)]", "To do"],
          ["bg-[var(--bb-aqua)]", "In progress"],
          ["bg-slate-400", "Locked"],
          ["bg-[var(--bb-orange-light)]", "Past date: confirm"],
          ["bg-[var(--bb-orange-deep)]", "Overdue"],
          ["bg-[var(--bb-green)]", "Done"],
        ].map(([c, l]) => (
          <span key={l} className="flex items-center gap-1">
            <span className={cn("inline-block size-2.5 rounded-full", c)} /> {l}
          </span>
        ))}
      </div>
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <div className="relative" style={{ width: width + 260 }}>
          {/* week header */}
          <div className="sticky top-0 z-10 flex border-b border-border bg-card text-[11px] text-muted-foreground">
            <div className="sticky left-0 z-10 w-[260px] shrink-0 bg-card px-3 py-2 font-semibold">
              Milestone / task
            </div>
            {Array.from({ length: weeks }, (_, i) => (
              <div
                key={i}
                className="shrink-0 border-l border-border/60 px-1 py-2"
                style={{ width: 7 * DAY_PX }}
              >
                {fmtDate(addDays(first, i * 7)).replace(/^\w+ /, "")}
              </div>
            ))}
          </div>
          {/* today */}
          <div
            className="pointer-events-none absolute bottom-0 top-0 z-0 w-px bg-[var(--bb-orange-deep)]/60"
            style={{ left: 260 + todayX }}
            title="Today"
          />
          {groups.map(({ ms, ts }) => (
            <div key={ms?.id ?? "none"} className="border-b border-border/60 last:border-b-0">
              <div className="flex items-center">
                <div className="sticky left-0 z-10 w-[260px] shrink-0 truncate bg-card px-3 py-2 text-sm font-semibold">
                  {ms ? ms.name : "No milestone"}
                </div>
                <div className="relative h-8" style={{ width }}>
                  {ms?.due && (
                    <div
                      className="absolute top-2 h-4 rounded-full bg-[var(--bb-blue)]/20 ring-1 ring-[var(--bb-blue)]/40"
                      style={{
                        left: x(ms.work_start ?? ms.planned_start ?? ms.due),
                        width: Math.max(
                          DAY_PX,
                          x(ms.due) - x(ms.work_start ?? ms.planned_start ?? ms.due) + DAY_PX,
                        ),
                      }}
                      title={`${ms.name}: due ${fmtDate(ms.due)}`}
                    />
                  )}
                </div>
              </div>
              {ts
                .sort((a, b) => a.due!.localeCompare(b.due!))
                .map((t) => (
                  <div key={t.id} className="flex items-center">
                    <div className="sticky left-0 z-10 w-[260px] shrink-0 truncate bg-card px-3 py-1 pl-6 text-xs">
                      <span className={cn(!isOpen(t) && "text-muted-foreground line-through")}>
                        {t.title}
                      </span>
                      <span className="text-muted-foreground">
                        {" "}
                        · {firstName(m.person(t.person_id)) || "unassigned"}
                      </span>
                    </div>
                    <div className="relative h-6" style={{ width }}>
                      <span
                        className={cn(
                          "absolute top-1.5 size-3 rounded-full ring-2 ring-card",
                          dot(t),
                        )}
                        style={{ left: x(t.due!) }}
                        title={`${t.title} · ${m.dueText(t)}`}
                      />
                    </div>
                  </div>
                ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
