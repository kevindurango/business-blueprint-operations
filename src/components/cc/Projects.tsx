import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { dayDiff, fmtDate, fmtDateYear, fmtTime, plural } from "@/lib/cc/dates";
import { isEventProjectName } from "@/lib/cc/events";
import { firstName, isAutoEventProject, isOpen, late, msDone, order } from "@/lib/cc/compute";
import * as act from "@/lib/cc/data";
import {
  HEALTH_LABEL,
  MS_LABEL,
  PRIORITIES,
  PRIORITY_LABEL,
  PROJECT_STATUS_LABEL,
  STATUSES,
  STATUS_LABEL,
  type Health,
  type Milestone,
  type Project,
  type ProjectStatus,
  type Task,
} from "@/lib/cc/types";
import {
  Card,
  CountBadge,
  Empty,
  Label,
  Pill,
  Section,
  StatusBar,
  fieldClass,
  compactFieldClass,
} from "./bits";
import { PageHero } from "./Hero";
import { useCc, useRun } from "./context";
import { TaskList } from "./TaskRow";
import { GateList } from "./Steps";
import { ProjectBoard, ProjectTimeline } from "./Views";
import { EventChanges } from "./EventChanges";
import { SessionDetails } from "./SessionDetails";
import { EventsWaiting } from "./EventsWaiting";
import { onlyTiers, useWorkflowTiers } from "@/lib/cc/use-workflow-tiers";

const HEALTH_CLASS: Record<Health, string> = {
  on_track: "cc-tone-done dark:bg-emerald-950 dark:text-emerald-200",
  at_risk: "cc-tone-warn dark:bg-amber-950 dark:text-amber-200",
  off_track: "cc-tone-bad dark:bg-red-950 dark:text-red-200",
};

/** Short names for a project's missing details, as shown on the project cards. */
const GAP_SHORT: Record<string, string> = {
  "No outcome written": "outcome",
  "No lead": "lead",
  "No start date": "start date",
  "No end date": "end date",
  "No milestones": "milestones",
  "No tasks": "tasks",
};

function HealthPill({ pr, compact }: { pr: Project; compact?: boolean }) {
  // Automatic event projects run by their tasks: on the cards, a status only shows once someone has set it.
  if (compact && isAutoEventProject(pr) && !(pr.health && pr.health_reviewed)) return null;
  if (!pr.health)
    return <Pill className="border border-border text-muted-foreground">Status not set</Pill>;
  // On the cards an unreviewed default is shown as unreviewed, not as a confident green.
  if (compact && !pr.health_reviewed)
    return (
      <Pill className="border border-dashed border-border text-muted-foreground">
        {HEALTH_LABEL[pr.health]}? · not reviewed
      </Pill>
    );
  return (
    <Pill className={HEALTH_CLASS[pr.health]}>
      {HEALTH_LABEL[pr.health]}
      {!pr.health_reviewed && " (default, not reviewed)"}
    </Pill>
  );
}

type ProjFilter = "all" | "mine" | "events" | "other" | "overdue" | "review";
type ProjSort = "due" | "name" | "progress" | "overdue";

export function ProjectsView() {
  const { m, nav, go } = useCc();
  const [creating, setCreating] = useState(false);
  // Projects (not event projects) first: recurring event projects are under Events.
  const [filter, setFilter] = useState<ProjFilter>("other");
  const [sort, setSort] = useState<ProjSort>("due");
  // Small events (Workshop Wednesday, AI Friday, Dale Direct…) aren't listed: they run by themselves. Medium and
  // big events are. (Their tasks are in people's worklists as usual, and Search still finds them.)
  const tiers = useWorkflowTiers();
  const pr = m.project(nav.projectId);
  if (pr && m.projects.includes(pr)) return <ProjectPage pr={pr} />;
  const active = m.projects.filter(
    (p) => p.status !== "completed" && p.status !== "cancelled" && !onlyTiers(tiers, p, ["small"]),
  );
  const completed = m.projects.filter((p) => p.status === "completed");
  const incomplete = active.filter((p) => m.gaps(p).length > 0).length;
  const me = m.data.myPersonId;
  const overdueOf = (id: string) =>
    m.projTasks(id).filter((t) => late(t) && !t.needs_confirmation).length;
  const FILTERS: [ProjFilter, string, (p: Project) => boolean][] = [
    ["other", "Projects", (p) => !p.event],
    ["events", "Events", (p) => !!p.event],
    ["all", "All", () => true],
    [
      "mine",
      "Mine",
      (p) => !!me && (p.lead_id === me || m.projTasks(p.id).some((t) => t.person_id === me)),
    ],
    ["overdue", "Has overdue", (p) => overdueOf(p.id) > 0],
    ["review", "Needs review", (p) => m.gaps(p).length > 0],
  ];
  const test = FILTERS.find(([id]) => id === filter)![2];
  const shown = active.filter(test).sort((a, b) => {
    // Projects before event projects wherever both are listed.
    const ev = Number(!!a.event) - Number(!!b.event);
    if (ev) return ev;
    if (sort === "name") return a.name.localeCompare(b.name);
    if (sort === "progress")
      return (m.counts(m.projTasks(a.id)).pct ?? 0) - (m.counts(m.projTasks(b.id)).pct ?? 0);
    if (sort === "overdue")
      return overdueOf(b.id) - overdueOf(a.id) || a.name.localeCompare(b.name);
    return (a.target ?? "9999").localeCompare(b.target ?? "9999") || a.name.localeCompare(b.name);
  });
  return (
    <div>
      <PageHero
        compact
        title="Projects"
        sub={
          incomplete > 0
            ? `${incomplete} of ${active.length} projects need details filled in (dates, milestones or a status review).`
            : `${plural(active.length, "active project")}.`
        }
        action={
          !creating && (
            <Button size="sm" onClick={() => setCreating(true)}>
              + New project
            </Button>
          )
        }
      />
      {creating && (
        <div className="mt-4">
          <ProjectForm
            onDone={(id) => {
              setCreating(false);
              if (id) go({ projectId: id });
            }}
          />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-card p-3 shadow-[0_10px_30px_rgba(0,37,76,0.08)]">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter projects">
          {FILTERS.map(([id, label, fn]) => (
            <Button
              key={id}
              size="sm"
              variant={filter === id ? "default" : "outline"}
              className="h-8 rounded-full"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
            >
              {label}
              <span className="ml-1.5 text-xs opacity-70">{active.filter(fn).length}</span>
            </Button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          Sort
          <select
            className={compactFieldClass}
            value={sort}
            onChange={(e) => setSort(e.target.value as ProjSort)}
          >
            <option value="due">End date (soonest first)</option>
            <option value="overdue">Most overdue first</option>
            <option value="progress">Least progress first</option>
            <option value="name">Name</option>
          </select>
        </label>
      </div>
      {/* Events: the big events coming up that aren't approved yet (they get their project when approved). */}
      {filter === "events" && (
        <EventsWaiting all horizonDays={400} title="Coming up: big events waiting for approval" />
      )}
      <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
        {shown.map((p) => {
          const ts = m.projTasks(p.id);
          const c = m.counts(ts);
          const sched = ts.filter(m.isScheduled).length;
          // Automatic event projects: a name like "Deep Dive · Wed, 20 Jan 2027" already has the dates, and a lead
          // only shows once set.
          const auto = isAutoEventProject(p);
          const info = [
            (p.lead_id || !auto) && `Lead: ${m.person(p.lead_id)?.name ?? "No lead"}`,
            !(auto && isEventProjectName(p.name)) &&
              (p.start && p.start === p.target
                ? `Date: ${fmtDateYear(p.start)}`
                : `Dates: ${p.start ? fmtDateYear(p.start) : "No start"} → ${p.target ? fmtDateYear(p.target) : "no end date"}`),
          ]
            .filter(Boolean)
            .join(" · ");
          // The first open task by due date (what has to happen next).
          const next = ts
            .filter((t) => isOpen(t) && t.due)
            .sort((a, b) => a.due!.localeCompare(b.due!) || a.title.localeCompare(b.title))[0];
          // The status pill already says when the status isn't reviewed.
          const gaps = m.gaps(p).filter((g) => g !== "Status not reviewed");
          return (
            <Card key={p.id} onClick={() => go({ projectId: p.id })}>
              <div className="flex flex-wrap items-center gap-1.5">
                <HealthPill pr={p} compact />
                {p.status !== "active" && (
                  <Pill className="bg-muted text-muted-foreground">
                    {PROJECT_STATUS_LABEL[p.status]}
                  </Pill>
                )}
                {p.restricted && <Pill className="cc-tone-mgmt">Restricted · management only</Pill>}
                {overdueOf(p.id) > 0 && (
                  <Pill className="cc-tone-solid-bad font-bold">{overdueOf(p.id)} overdue</Pill>
                )}
                {p.event && (
                  <Pill className="cc-tone-progress dark:bg-sky-950 dark:text-sky-200">Event</Pill>
                )}
              </div>
              <div className="mt-2 font-semibold">{p.name}</div>
              {info && <div className="mt-1 text-xs text-muted-foreground">{info}</div>}
              <div className="mt-3">
                <StatusBar c={c} />
              </div>
              <div className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground">
                <span>
                  {c.total
                    ? `${c.pct}% complete · ${c.done} of ${c.total} tasks done`
                    : "No tasks yet"}
                </span>
                <span>
                  {plural(m.projMs(p.id).length, "milestone")}
                  {c.in_progress ? ` · ${c.in_progress} in progress` : ""}
                  {c.blocked ? ` · ${c.blocked} blocked` : ""}
                  {sched ? ` · ${sched} not active yet` : ""}
                </span>
              </div>
              {next && (
                <div className="mt-1.5 truncate text-xs">
                  <span className="font-medium">Next:</span> {next.title}
                  <span className="text-muted-foreground">
                    {" "}
                    · due {fmtDate(next.due)}
                    {next.person_id ? ` (${firstName(m.person(next.person_id))})` : ""}
                  </span>
                </div>
              )}
              {gaps.length > 0 && (
                <div className="mt-3 border-t border-border pt-2 text-xs text-muted-foreground">
                  <span className="font-medium text-[var(--bb-warn-ink)]">To fill in:</span>{" "}
                  {gaps.map((g) => GAP_SHORT[g] ?? g).join(" · ")}
                </div>
              )}
            </Card>
          );
        })}
      </div>
      {!active.length && <Empty>No active projects yet.</Empty>}
      {active.length > 0 && !shown.length && <Empty>No projects match this filter.</Empty>}
      {completed.length > 0 && (
        <p className="mt-4 text-sm text-muted-foreground">
          Completed: {completed.map((p) => p.name).join(", ")}
        </p>
      )}
    </div>
  );
}

function ProjectPage({ pr }: { pr: Project }) {
  const { m, go, actor } = useCc();
  const run = useRun();
  const [editing, setEditing] = useState(false);
  const [addingMs, setAddingMs] = useState(false);
  const [addingTask, setAddingTask] = useState<string | null>(null); // "" = no milestone
  const [view, setView] = useState<"list" | "board" | "timeline">("list");
  const ts = m.projTasks(pr.id);
  const mss = m.projMs(pr.id);
  const c = m.counts(ts);
  const gaps = m.gaps(pr);
  const notes = m.data.notes
    .filter((n) => n.project_id === pr.id)
    .sort((a, b) => b.at.localeCompare(a.at));
  const history = m.data.activity
    .filter((a) => a.project_id === pr.id)
    .sort((a, b) => b.at.localeCompare(a.at));
  const days = dayDiff(pr.target);
  const open = ts.filter(isOpen);
  const within7 = (t: Task) => {
    const n = dayDiff(t.due);
    return n !== null && n >= 0 && n <= 7;
  };
  // Needs attention: each milestone and task once, with every reason it's listed (most serious first).
  type Why = { label: string; tone: "bad" | "warn" | "info" };
  const msItems = mss
    .filter((x) => !msDone(x))
    .map((x) => {
      const why: Why[] = [];
      if (m.msAtRisk(x)) why.push({ label: "at risk: due soon, work outstanding", tone: "bad" });
      if (!m.msTasks(x.id).length) why.push({ label: "no tasks yet", tone: "warn" });
      if (!x.owner_id) why.push({ label: "no owner", tone: "warn" });
      if (!x.due) why.push({ label: "no due date", tone: "warn" });
      return { x, why };
    })
    .filter((i) => i.why.length);
  const taskItems = open
    .map((t) => {
      const why: Why[] = [];
      if (late(t) && !t.needs_confirmation) why.push({ label: "overdue", tone: "bad" });
      if (late(t) && t.needs_confirmation) why.push({ label: "past date: confirm", tone: "warn" });
      if (t.status === "blocked") why.push({ label: "blocked", tone: "bad" });
      if (within7(t)) why.push({ label: "due within 7 days", tone: "info" });
      if (!t.person_id) why.push({ label: "no owner", tone: "warn" });
      return { t, why };
    })
    .filter((i) => i.why.length)
    .sort(
      (a, b) =>
        b.why.filter((w) => w.tone === "bad").length -
          a.why.filter((w) => w.tone === "bad").length ||
        (a.t.due ?? "9999").localeCompare(b.t.due ?? "9999"),
    );
  const unlinked = ts.filter((t) => !t.milestone_id).length;

  // Who's doing what
  const assignees = new Map<string, Task[]>();
  for (const t of ts) {
    const k = t.person_id ?? "";
    assignees.set(k, [...(assignees.get(k) ?? []), t]);
  }
  const whoRows = [...assignees]
    .map(([pid, list]) => ({ pid, name: m.person(pid)?.name ?? "Unassigned", c: m.counts(list) }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div>
      <PageHero
        eyebrow={
          <button
            type="button"
            className="font-semibold normal-case tracking-normal text-[#cfe3f3] hover:text-white"
            onClick={() => go({ projectId: null })}
          >
            ← All projects
            <span className="ml-2 uppercase tracking-wider text-[#9cc5e6]">
              {pr.restricted ? "· Restricted · management only" : "· Project"}
            </span>
          </button>
        }
        title={pr.name}
        sub={
          <>
            Lead: {m.person(pr.lead_id)?.name ?? "no lead"}
            {pr.target && ` · ends ${fmtDateYear(pr.target)}`}
          </>
        }
        action={
          !editing && (
            <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
              Edit project
            </Button>
          )
        }
      />
      {editing && (
        <div className="mt-4">
          <ProjectForm pr={pr} onDone={() => setEditing(false)} />
        </div>
      )}
      <SessionDetails pr={pr} />

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-muted-foreground">Outcome</dt>
            <dd>{pr.goal || "Not written yet"}</dd>
            {pr.description && (
              <>
                <dt className="text-muted-foreground">Description</dt>
                <dd className="whitespace-pre-wrap">{pr.description}</dd>
              </>
            )}
            <dt className="text-muted-foreground">Lead</dt>
            <dd>{m.person(pr.lead_id)?.name ?? "No lead"}</dd>
            <dt className="text-muted-foreground">Start</dt>
            <dd>{pr.start ? fmtDateYear(pr.start) : "No start date"}</dd>
            <dt className="text-muted-foreground">End / target</dt>
            <dd>
              {pr.target
                ? `${fmtDateYear(pr.target)}${days !== null ? (days < 0 ? " (passed)" : ` · ${plural(days, "day")} to go`) : ""}`
                : "No end date"}
            </dd>
            {pr.event && (
              <>
                <dt className="text-muted-foreground">Calendar event</dt>
                <dd>
                  {pr.event.title} · {fmtDateYear(pr.event.start)}
                  {pr.event.end && ` – ${fmtDateYear(pr.event.end)}`}
                </dd>
              </>
            )}
            <dt className="text-muted-foreground">State</dt>
            <dd>{PROJECT_STATUS_LABEL[pr.status]}</dd>
          </dl>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <HealthPill pr={pr} />
            <select
              className={compactFieldClass}
              value=""
              aria-label="Change status"
              onChange={(e) => {
                const h = e.target.value as Health;
                if (h)
                  void run(
                    () => act.setHealth(actor, pr.id, h, HEALTH_LABEL[h]),
                    `Status: ${HEALTH_LABEL[h]}`,
                  );
              }}
            >
              <option value="">Change status…</option>
              {(Object.keys(HEALTH_LABEL) as Health[]).map((h) => (
                <option key={h} value={h}>
                  {HEALTH_LABEL[h]}
                </option>
              ))}
            </select>
          </div>
          {pr.health_reviewed && pr.health_by && (
            <p className="mt-1 text-xs text-muted-foreground">
              Set by {pr.health_by} · {fmtTime(pr.health_at)} · management only
            </p>
          )}
        </Card>
        <Card>
          <h3 className="font-semibold">Progress</h3>
          <div className="mt-2">
            <StatusBar c={c} />
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            {c.total ? `${c.pct}% complete · ${c.done} of ${c.total} tasks done` : "No tasks yet"} ·{" "}
            {plural(mss.length, "milestone")} ({mss.filter(msDone).length} done) · {c.in_progress}{" "}
            in progress · {c.not_started} not started · {c.blocked} blocked · {c.overdue} overdue
          </p>
          {gaps.length > 0 && (
            <p className="mt-2 text-sm text-[var(--bb-warn-ink)]">
              Missing information: {gaps.join(" · ")}
            </p>
          )}
          <h3 className="mt-4 font-semibold">
            Project notes{" "}
            <span className="text-xs font-normal text-muted-foreground">management only</span>
          </h3>
          <ProjectNoteForm projectId={pr.id} />
          <ul className="mt-2 space-y-2 text-sm">
            {notes.map((n) => (
              <li key={n.id} className="rounded-lg border border-border p-2">
                <p className="whitespace-pre-wrap">{n.text}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {n.by_label} · {fmtTime(n.at)}
                </p>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <EventChanges projectId={pr.id} />

      <Section title="Needs attention" count={msItems.length + taskItems.length}>
        {msItems.length || taskItems.length ? (
          <AttentionList msItems={msItems} taskItems={taskItems} />
        ) : (
          <Empty>Nothing overdue, blocked, due soon or unowned.</Empty>
        )}
      </Section>

      {m.projectGates(pr.id).length > 0 && (
        <Section
          title="Confirmations from other teams"
          count={m.projectGates(pr.id).filter((g) => g.status !== "confirmed").length}
          description="Steps the NZ team does that our tasks wait for. Confirm each one when they say it's done; the tasks behind it unlock. These aren't tasks, so they're not in any list or count."
        >
          <Card>
            <GateList gates={m.projectGates(pr.id)} projectId={pr.id} />
          </Card>
        </Section>
      )}

      <Section
        title="Milestones"
        count={mss.length}
        action={
          !addingMs && (
            <Button size="sm" variant="outline" onClick={() => setAddingMs(true)}>
              + Add milestone
            </Button>
          )
        }
      >
        {addingMs && (
          <div className="mb-3">
            <MilestoneForm pr={pr} onDone={() => setAddingMs(false)} />
          </div>
        )}
        {mss.length ? (
          <div className="space-y-3">
            {mss.map((x) => (
              <MilestoneBlock
                key={x.id}
                ms={x}
                pr={pr}
                onAddTask={() => setAddingTask(x.id)}
                addingTask={addingTask === x.id}
                onTaskDone={() => setAddingTask(null)}
              />
            ))}
          </div>
        ) : (
          <Empty>
            No milestones for this project yet. Add one for each stage or deliverable, then link
            tasks to it.
          </Empty>
        )}
        {unlinked > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            {plural(unlinked, "task")} in this project {unlinked === 1 ? "isn't" : "aren't"} linked
            to a milestone. They're listed under All tasks.
          </p>
        )}
      </Section>

      <Section title="Who's doing what">
        {whoRows.length ? (
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  {[
                    "Person",
                    "Done",
                    "In progress",
                    "Not started",
                    "Blocked",
                    "Overdue",
                    "Progress",
                  ].map((h) => (
                    <th key={h} className="px-3 py-2 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {whoRows.map((r) => (
                  <tr
                    key={r.pid || "none"}
                    className={cn(r.pid && "cursor-pointer hover:bg-muted/50")}
                    onClick={() => r.pid && go({ tab: "people", personId: r.pid })}
                  >
                    <td className="px-3 py-2 font-medium">
                      {r.name}
                      {r.pid === pr.lead_id && (
                        <span className="ml-1 text-xs text-muted-foreground">(lead)</span>
                      )}
                    </td>
                    <td
                      className={cn(
                        "px-3 py-2 tabular-nums",
                        !r.c.done && "text-muted-foreground/50",
                      )}
                    >
                      {r.c.done}
                    </td>
                    <td
                      className={cn(
                        "px-3 py-2 tabular-nums",
                        !r.c.in_progress && "text-muted-foreground/50",
                      )}
                    >
                      {r.c.in_progress}
                    </td>
                    <td
                      className={cn(
                        "px-3 py-2 tabular-nums",
                        !r.c.not_started && "text-muted-foreground/50",
                      )}
                    >
                      {r.c.not_started}
                    </td>
                    <td
                      className={cn(
                        "px-3 py-2 tabular-nums",
                        !r.c.blocked && "text-muted-foreground/50",
                      )}
                    >
                      {r.c.blocked}
                    </td>
                    <td className="px-3 py-2 text-[var(--bb-bad-ink)]">{r.c.overdue || ""}</td>
                    <td className="min-w-[120px] px-3 py-2">
                      <StatusBar c={r.c} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No tasks in this project yet.</Empty>
        )}
      </Section>

      <Section
        title="All tasks"
        count={ts.length}
        action={
          addingTask !== "" && (
            <Button size="sm" variant="outline" onClick={() => setAddingTask("")}>
              + Add task
            </Button>
          )
        }
      >
        {addingTask === "" && (
          <div className="mb-3">
            <ProjectTaskForm pr={pr} milestoneId="" onDone={() => setAddingTask(null)} />
          </div>
        )}
        <div className="mb-3 flex gap-1" role="group" aria-label="Show tasks as">
          {(["list", "board", "timeline"] as const).map((v) => (
            <Button
              key={v}
              size="sm"
              variant={view === v ? "default" : "outline"}
              className="h-8 rounded-full capitalize"
              aria-pressed={view === v}
              onClick={() => setView(v)}
            >
              {v}
            </Button>
          ))}
        </div>
        {view === "board" ? (
          <ProjectBoard tasks={ts} />
        ) : view === "timeline" ? (
          <ProjectTimeline tasks={ts} milestones={mss} start={pr.start} target={pr.target} />
        ) : (
          <TaskFilters
            ts={
              m.mode === "admin"
                ? [...m.mainTasks.filter((x) => x.project_id === pr.id), ...ts]
                : ts
            }
            mss={mss}
          />
        )}
      </Section>

      <Section title="Project history">
        {history.length ? (
          <ul className="space-y-1 text-sm text-muted-foreground">
            {history.map((h) => (
              <li key={h.id}>
                {fmtTime(h.at)} · {h.by_label}: {h.text}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            No project changes recorded yet. Each task keeps its own history.
          </p>
        )}
      </Section>
    </div>
  );
}

type AttnWhy = { label: string; tone: "bad" | "warn" | "info" };
const WHY_CLASS = { bad: "cc-tone-bad", warn: "cc-tone-warn", info: "cc-tone-info" } as const;

/** One checklist: milestones, then tasks, each once with its reasons. */
function AttentionList({
  msItems,
  taskItems,
}: {
  msItems: { x: Milestone; why: AttnWhy[] }[];
  taskItems: { t: Task; why: AttnWhy[] }[];
}) {
  const { m } = useCc();
  const [all, setAll] = useState(false);
  const tasks = all ? taskItems : taskItems.slice(0, 8);
  const reasons = (why: AttnWhy[]) =>
    why.map((w) => (
      <Pill key={w.label} className={WHY_CLASS[w.tone]}>
        {w.label}
      </Pill>
    ));
  return (
    <Card className="p-0">
      <ul className="divide-y divide-border text-sm">
        {msItems.map(({ x, why }) => (
          <li key={x.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Milestone
            </span>
            <span className="font-medium">{x.name}</span>
            <span className="text-xs text-muted-foreground">
              {x.due ? `due ${fmtDate(x.due)}` : ""}
              {x.owner_id ? ` · ${m.person(x.owner_id)?.name}` : ""}
            </span>
            <span className="flex flex-wrap gap-1">{reasons(why)}</span>
          </li>
        ))}
        {tasks.map(({ t, why }) => (
          <li key={t.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Task
            </span>
            <span className="font-medium">{t.title}</span>
            <span className="text-xs text-muted-foreground">
              {m.person(t.person_id)?.name ?? "Unassigned"} · {m.dueText(t)}
            </span>
            <span className="flex flex-wrap gap-1">{reasons(why)}</span>
          </li>
        ))}
      </ul>
      {taskItems.length > 8 && (
        <div className="border-t border-border px-2 py-1">
          <Button size="sm" variant="ghost" onClick={() => setAll(!all)}>
            {all ? "Show fewer" : `Show all ${taskItems.length} tasks`}
          </Button>
        </div>
      )}
    </Card>
  );
}

function MilestoneBlock({
  ms,
  pr,
  onAddTask,
  addingTask,
  onTaskDone,
}: {
  ms: Milestone;
  pr: Project;
  onAddTask: () => void;
  addingTask: boolean;
  onTaskDone: () => void;
}) {
  const { m } = useCc();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const ts = m.msTasks(ms.id).sort(order);
  const c = m.counts(ts);
  // What "Open" lists: admins see a task with steps as one row (its steps are inside it); the team sees each step.
  const rows =
    m.mode === "admin"
      ? [...m.mainTasks.filter((x) => x.milestone_id === ms.id), ...ts.filter((x) => !x.parent_id)]
      : ts;
  const n = dayDiff(ms.due);
  const act = m.msActiveFrom(ms);
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-1.5">
        <Pill
          className={
            msDone(ms)
              ? "cc-tone-done"
              : ms.status === "blocked"
                ? "cc-tone-bad"
                : ms.status === "not_started"
                  ? "bg-muted text-muted-foreground"
                  : "cc-tone-progress"
          }
        >
          {MS_LABEL[ms.status]}
        </Pill>
        {ms.due && (
          <Pill
            className={
              n !== null && n < 0 && !msDone(ms)
                ? "cc-tone-solid-bad"
                : "border border-border text-muted-foreground"
            }
          >
            Due {fmtDate(ms.due)}
          </Pill>
        )}
        {m.msAtRisk(ms) && <Pill className="cc-tone-warn">At risk</Pill>}
        {ms.source === "team" && (
          <Pill className="cc-tone-info">Added by {firstName(m.person(ms.created_by_person))}</Pill>
        )}
        {act && (
          <Pill className="border border-dashed border-border text-muted-foreground">
            {act.date > m.now
              ? `Scheduled · active from ${fmtDate(act.date)}`
              : `Active since ${fmtDate(act.date)}`}
          </Pill>
        )}
      </div>
      <div className="mt-2 font-semibold">{ms.name}</div>
      {ms.description && (
        <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{ms.description}</p>
      )}
      {ms.deliverable && (
        <p className="mt-1 text-sm">
          <span className="text-muted-foreground">Deliverable:</span> {ms.deliverable}
        </p>
      )}
      <p className="mt-1 text-xs text-muted-foreground">
        Owner: {m.person(ms.owner_id)?.name ?? "No owner"} · {c.done} of {c.total} tasks done ·{" "}
        {c.blocked} blocked · {c.total - c.done} outstanding
        {ms.planned_start && ` · planned start ${fmtDate(ms.planned_start)}`}
      </p>
      <div className="mt-2">
        <StatusBar c={c} />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => setOpen(!open)}>
          {open ? "Hide tasks" : `Open (${rows.length})`}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setEditing(!editing)}>
          Edit
        </Button>
      </div>
      {editing && (
        <div className="mt-3">
          <MilestoneForm pr={pr} ms={ms} onDone={() => setEditing(false)} />
        </div>
      )}
      {open && (
        <div className="mt-3 space-y-2">
          <TaskList tasks={rows} showPerson empty="No tasks linked to this milestone yet." />
          {addingTask ? (
            <ProjectTaskForm pr={pr} milestoneId={ms.id} onDone={onTaskDone} />
          ) : (
            <Button size="sm" variant="outline" onClick={onAddTask}>
              + Add task to this milestone
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

type GroupBy = "status" | "person" | "milestone" | "priority" | "due";

function TaskFilters({ ts, mss }: { ts: Task[]; mss: Milestone[] }) {
  const { m } = useCc();
  const [group, setGroup] = useState<GroupBy>("status");
  const [status, setStatus] = useState("all");
  const [personF, setPersonF] = useState("all");
  const [msF, setMsF] = useState("all");
  const [prioF, setPrioF] = useState("all");
  const [show, setShow] = useState("all");
  const list = ts
    .filter((t) => status === "all" || (status === "open" ? isOpen(t) : t.status === status))
    .filter(
      (t) => personF === "all" || (personF === "none" ? !t.person_id : t.person_id === personF),
    )
    .filter((t) => msF === "all" || (msF === "none" ? !t.milestone_id : t.milestone_id === msF))
    .filter((t) => prioF === "all" || t.priority === prioF)
    .filter(
      (t) =>
        show === "all" || (show === "active" ? isOpen(t) && !m.isScheduled(t) : m.isScheduled(t)),
    )
    .sort(order);
  // Group keys are "<sort key>|<label>" so groups sort in a fixed order but show a clean label.
  const dueBucket = (t: Task) => {
    if (t.status === "done") return "5|Done";
    const n = dayDiff(t.due);
    if (n === null) return "4|No due date";
    if (n < 0) return "0|Overdue";
    if (n <= 7) return "1|Due within 7 days";
    if (n <= 30) return "2|Due within 30 days";
    return "3|Later";
  };
  const keyOf = (t: Task): string => {
    switch (group) {
      case "status":
        return `${["blocked", "in_progress", "not_started", "done"].indexOf(t.status)}|${STATUS_LABEL[t.status]}`;
      case "priority":
        return `${PRIORITIES.indexOf(t.priority)}|${PRIORITY_LABEL[t.priority]}`;
      case "person": {
        const n = m.person(t.person_id)?.name;
        return n ? `0${n}|${n}` : "1|Unassigned";
      }
      case "milestone": {
        const n = m.milestone(t.milestone_id)?.name;
        return n ? `0${n}|${n}` : "1|No milestone";
      }
      case "due":
        return dueBucket(t);
    }
  };
  const groups = new Map<string, Task[]>();
  for (const t of list) {
    const k = keyOf(t);
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  const sorted = [...groups].sort(([a], [b]) => a.localeCompare(b));
  const assigneeIds = [...new Set(ts.map((t) => t.person_id).filter(Boolean))] as string[];
  const sel = (
    label: string,
    value: string,
    set: (v: string) => void,
    opts: [string, string][],
  ) => (
    <div>
      <Label>{label}</Label>
      <select
        className={cn(compactFieldClass, "w-full")}
        value={value}
        onChange={(e) => set(e.target.value)}
        aria-label={label}
      >
        {opts.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
  return (
    <div>
      <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-6">
        {sel("Group by", group, (v) => setGroup(v as GroupBy), [
          ["status", "Status"],
          ["person", "Person"],
          ["milestone", "Milestone"],
          ["priority", "Priority"],
          ["due", "Due date"],
        ])}
        {sel("Status", status, setStatus, [
          ["all", "All"],
          ["open", "All open"],
          ...STATUSES.map((s) => [s, STATUS_LABEL[s]] as [string, string]),
        ])}
        {sel("Person", personF, setPersonF, [
          ["all", "Everyone"],
          ...assigneeIds.map((id) => [id, m.person(id)?.name ?? "Unknown"] as [string, string]),
          ["none", "Unassigned"],
        ])}
        {sel("Milestone", msF, setMsF, [
          ["all", "All"],
          ["none", "No milestone"],
          ...mss.map((x) => [x.id, x.name] as [string, string]),
        ])}
        {sel("Priority", prioF, setPrioF, [
          ["all", "All"],
          ...PRIORITIES.map((p) => [p, PRIORITY_LABEL[p]] as [string, string]),
        ])}
        {sel("Show", show, setShow, [
          ["all", "All (full plan)"],
          ["active", "Active only"],
          ["scheduled", "Scheduled only"],
        ])}
      </div>
      {!ts.length ? (
        <Empty>No tasks in this project yet.</Empty>
      ) : !list.length ? (
        <Empty>No tasks match these filters.</Empty>
      ) : (
        <div className="space-y-4">
          {sorted.map(([k, items]) => (
            <div key={k}>
              <h3 className="mb-2 flex items-center text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {k.slice(k.indexOf("|") + 1)}
                <CountBadge n={items.length} />
              </h3>
              <TaskList tasks={items} showPerson />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------- Forms ----------------

export function ProjectForm({ pr, onDone }: { pr?: Project; onDone: (id?: string) => void }) {
  const { m, actor } = useCc();
  const run = useRun();
  const [f, setF] = useState({
    name: pr?.name ?? "",
    goal: pr?.goal ?? "",
    description: pr?.description ?? "",
    lead_id: pr?.lead_id ?? "",
    start: pr?.start ?? "",
    target: pr?.target ?? "",
    status: pr?.status ?? "active",
    lead: pr?.activation_lead_days?.toString() ?? "",
    restricted: pr?.restricted ?? false,
  });
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch });
  return (
    <form
      className="grid gap-3 rounded-xl border border-border bg-card p-4 md:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!f.name.trim()) return toast.error("Give the project a name");
        if (f.start && f.target && f.target < f.start)
          return toast.error("The end date can't be before the start date");
        const lead = f.lead === "" ? null : Math.min(365, Math.max(0, Number(f.lead)));
        const fields: Partial<Project> = {
          name: f.name.trim().slice(0, 160),
          goal: f.goal.slice(0, 2000),
          description: f.description.slice(0, 5000),
          lead_id: f.lead_id || null,
          start: f.start || null,
          target: f.target || null,
          status: f.status as ProjectStatus,
          activation_lead_days: lead,
        };
        if (!pr) {
          void run(async () => {
            const id = await act.saveProject(
              actor,
              null,
              { ...fields, restricted: f.restricted },
              `Created this project${f.restricted ? " (restricted)" : ""}`,
            );
            onDone(id);
          }, "Project created");
          return;
        }
        const names: [keyof Project, string][] = [
          ["name", "name"],
          ["goal", "outcome"],
          ["description", "description"],
          ["lead_id", "lead"],
          ["start", "start date"],
          ["target", "end date"],
          ["status", "state"],
          ["activation_lead_days", "activation lead"],
        ];
        const changed = names
          .filter(([k]) => (fields[k] ?? null) !== (pr[k] ?? null))
          .map(([, l]) => l);
        const leadNote =
          fields.lead_id !== pr.lead_id
            ? ` (lead: ${m.person(fields.lead_id)?.name ?? "none"})`
            : "";
        void run(
          async () => {
            if (changed.length)
              await act.saveProject(
                actor,
                pr.id,
                fields,
                `Changed ${changed.join(", ")}${leadNote}`,
              );
            if (f.restricted !== pr.restricted)
              await act.setProjectRestricted(actor, pr.id, f.restricted);
            onDone(pr.id);
          },
          f.restricted !== pr.restricted
            ? f.restricted
              ? "Restricted: only admins can see this project now"
              : "The team can see this project now"
            : "Project saved",
        );
      }}
    >
      <div className="md:col-span-2">
        <Label htmlFor="pf-name">Name</Label>
        <input
          id="pf-name"
          className={fieldClass}
          value={f.name}
          maxLength={160}
          onChange={(e) => set({ name: e.target.value })}
          required
        />
      </div>
      <div className="md:col-span-2">
        <Label htmlFor="pf-goal">Outcome</Label>
        <Textarea
          id="pf-goal"
          rows={2}
          value={f.goal}
          maxLength={2000}
          onChange={(e) => set({ goal: e.target.value })}
        />
      </div>
      <div className="md:col-span-2">
        <Label htmlFor="pf-desc">Description</Label>
        <Textarea
          id="pf-desc"
          rows={3}
          value={f.description}
          maxLength={5000}
          onChange={(e) => set({ description: e.target.value })}
        />
      </div>
      <div>
        <Label htmlFor="pf-lead">Lead</Label>
        <select
          id="pf-lead"
          className={fieldClass}
          value={f.lead_id}
          onChange={(e) => set({ lead_id: e.target.value })}
        >
          <option value="">No lead</option>
          {m.people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label htmlFor="pf-state">State</Label>
        <select
          id="pf-state"
          className={fieldClass}
          value={f.status}
          onChange={(e) => set({ status: e.target.value as ProjectStatus })}
        >
          {(["draft", "active", "on_hold", "completed"] as ProjectStatus[]).map((s) => (
            <option key={s} value={s}>
              {PROJECT_STATUS_LABEL[s]}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label htmlFor="pf-start">Start</Label>
        <input
          id="pf-start"
          type="date"
          className={fieldClass}
          value={f.start}
          onChange={(e) => set({ start: e.target.value })}
        />
      </div>
      <div>
        <Label htmlFor="pf-end">End / target</Label>
        <input
          id="pf-end"
          type="date"
          className={fieldClass}
          value={f.target}
          onChange={(e) => set({ target: e.target.value })}
        />
      </div>
      <div>
        <Label htmlFor="pf-lead-days">Activation lead (days before work starts)</Label>
        <input
          id="pf-lead-days"
          type="number"
          min={0}
          max={365}
          placeholder="7"
          className={fieldClass}
          value={f.lead}
          onChange={(e) => set({ lead: e.target.value })}
        />
      </div>
      <label className="flex items-center gap-2 self-end text-sm">
        <input
          type="checkbox"
          checked={f.restricted}
          onChange={(e) => set({ restricted: e.target.checked })}
        />{" "}
        Restricted (management only)
      </label>
      <div className="flex gap-2 md:col-span-2">
        <Button size="sm" type="submit">
          {pr ? "Save project" : "Create project"}
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={() => onDone()}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function MilestoneForm({ pr, ms, onDone }: { pr: Project; ms?: Milestone; onDone: () => void }) {
  const { m, actor } = useCc();
  const run = useRun();
  const [f, setF] = useState({
    name: ms?.name ?? "",
    description: ms?.description ?? "",
    deliverable: ms?.deliverable ?? "",
    owner_id: ms?.owner_id ?? "",
    due: ms?.due ?? "",
    status: ms?.status ?? "not_started",
    work_start: ms?.work_start ?? "",
    active_from: ms?.active_from ?? "",
  });
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch });
  return (
    <form
      className="grid gap-3 rounded-xl border border-border bg-card p-4 md:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!f.name.trim()) return toast.error("Give the milestone a name");
        const fields: Partial<Milestone> = {
          name: f.name.trim().slice(0, 160),
          description: f.description.slice(0, 5000),
          deliverable: f.deliverable.slice(0, 2000),
          owner_id: f.owner_id || null,
          due: f.due || null,
          status: f.status as Milestone["status"],
          work_start: f.work_start || null,
          active_from: f.active_from || null,
        };
        void run(
          () =>
            act.saveMilestone(
              actor,
              ms?.id ?? null,
              pr.id,
              fields,
              pr.restricted,
              m.projMs(pr.id).length,
            ),
          ms ? "Milestone saved" : "Milestone added",
        ).then((ok) => ok && onDone());
      }}
    >
      <div className="md:col-span-2">
        <Label htmlFor="mf-name">Milestone</Label>
        <input
          id="mf-name"
          className={fieldClass}
          value={f.name}
          maxLength={160}
          onChange={(e) => set({ name: e.target.value })}
          required
        />
      </div>
      <div>
        <Label htmlFor="mf-desc">Description</Label>
        <Textarea
          id="mf-desc"
          rows={2}
          value={f.description}
          maxLength={5000}
          onChange={(e) => set({ description: e.target.value })}
        />
      </div>
      <div>
        <Label htmlFor="mf-del">Deliverable</Label>
        <Textarea
          id="mf-del"
          rows={2}
          value={f.deliverable}
          maxLength={2000}
          onChange={(e) => set({ deliverable: e.target.value })}
        />
      </div>
      <div>
        <Label htmlFor="mf-owner">Owner</Label>
        <select
          id="mf-owner"
          className={fieldClass}
          value={f.owner_id}
          onChange={(e) => set({ owner_id: e.target.value })}
        >
          <option value="">No owner</option>
          {m.people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label htmlFor="mf-status">Status</Label>
        <select
          id="mf-status"
          className={fieldClass}
          value={f.status}
          onChange={(e) => set({ status: e.target.value as Milestone["status"] })}
        >
          {(["not_started", "in_progress", "awaiting_approval", "complete"] as const).map((s) => (
            <option key={s} value={s}>
              {MS_LABEL[s]}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label htmlFor="mf-due">Due</Label>
        <input
          id="mf-due"
          type="date"
          className={fieldClass}
          value={f.due}
          onChange={(e) => set({ due: e.target.value })}
        />
      </div>
      <div>
        <Label htmlFor="mf-ws">Work starts (schedules its tasks)</Label>
        <input
          id="mf-ws"
          type="date"
          className={fieldClass}
          value={f.work_start}
          onChange={(e) => set({ work_start: e.target.value })}
        />
      </div>
      <div>
        <Label htmlFor="mf-af">Active from (overrides the calculation)</Label>
        <input
          id="mf-af"
          type="date"
          className={fieldClass}
          value={f.active_from}
          onChange={(e) => set({ active_from: e.target.value })}
        />
      </div>
      {ms?.planned_start && (
        <p className="self-end text-xs text-muted-foreground">
          Planned start from Project Hub: {fmtDate(ms.planned_start)}. Copy it into Work starts to
          schedule this milestone's tasks.
        </p>
      )}
      <div className="flex gap-2 md:col-span-2">
        <Button size="sm" type="submit">
          {ms ? "Save milestone" : "Add milestone"}
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function ProjectTaskForm({
  pr,
  milestoneId,
  onDone,
}: {
  pr: Project;
  milestoneId: string;
  onDone: () => void;
}) {
  const { m, actor } = useCc();
  const run = useRun();
  const [f, setF] = useState({
    title: "",
    description: "",
    personId: "",
    milestoneId,
    priority: "normal",
    due: "",
  });
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch });
  return (
    <form
      className="grid gap-3 rounded-xl border border-border bg-card p-4 md:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!f.title.trim()) return toast.error("Give the task a title");
        const p = m.person(f.personId);
        void run(
          () =>
            act.createTask(
              actor,
              {
                title: f.title.trim().slice(0, 300),
                description: f.description.slice(0, 4000),
                person_id: f.personId || null,
                project_id: pr.id,
                milestone_id: f.milestoneId || null,
                priority: f.priority as Task["priority"],
                due: f.due || null,
                restricted: pr.restricted,
                via_project: pr.restricted,
                created_by: m.data.myPersonId,
              },
              p ? `Created and assigned to ${p.name}` : "Created (no owner yet)",
            ),
          p ? `Task added for ${firstName(p)}` : "Task added",
        ).then((ok) => ok && onDone());
      }}
    >
      <div className="md:col-span-2">
        <Label htmlFor={`pt-title-${milestoneId}`}>Task</Label>
        <input
          id={`pt-title-${milestoneId}`}
          className={fieldClass}
          value={f.title}
          maxLength={300}
          onChange={(e) => set({ title: e.target.value })}
          required
        />
      </div>
      <div className="md:col-span-2">
        <Label htmlFor={`pt-desc-${milestoneId}`}>Description</Label>
        <Textarea
          id={`pt-desc-${milestoneId}`}
          rows={2}
          value={f.description}
          maxLength={4000}
          onChange={(e) => set({ description: e.target.value })}
        />
      </div>
      <div>
        <Label>Assign to</Label>
        <select
          className={fieldClass}
          aria-label="Assign to"
          value={f.personId}
          onChange={(e) => set({ personId: e.target.value })}
        >
          <option value="">No owner yet</option>
          {m.people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label>Milestone</Label>
        <select
          className={fieldClass}
          aria-label="Milestone"
          value={f.milestoneId}
          onChange={(e) => set({ milestoneId: e.target.value })}
        >
          <option value="">No milestone</option>
          {m.projMs(pr.id).map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label>Priority</Label>
        <select
          className={fieldClass}
          aria-label="Priority"
          value={f.priority}
          onChange={(e) => set({ priority: e.target.value })}
        >
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABEL[p]}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label>Due</Label>
        <input
          type="date"
          aria-label="Due"
          className={fieldClass}
          value={f.due}
          onChange={(e) => set({ due: e.target.value })}
        />
      </div>
      <div className="flex gap-2 md:col-span-2">
        <Button size="sm" type="submit">
          Add task
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function ProjectNoteForm({ projectId }: { projectId: string }) {
  const { actor } = useCc();
  const run = useRun();
  const [text, setText] = useState("");
  return (
    <form
      className="mt-2 flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const v = text.trim();
        if (v)
          void run(
            () => act.addProjectNote(actor, projectId, v.slice(0, 4000)),
            "Note added (management only)",
          ).then((ok) => ok && setText(""));
      }}
    >
      <Textarea
        rows={1}
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={4000}
        placeholder="Add a note"
        aria-label="Project note"
      />
      <Button size="sm" type="submit" disabled={!text.trim()}>
        Add
      </Button>
    </form>
  );
}
