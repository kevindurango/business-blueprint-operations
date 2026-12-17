// The Command Centre's rules (overdue, scheduling, workload, focus, project health), following
// the Command Centre rebuild spec. Pure functions over one data snapshot.
import { addDays, dayDiff, fmtDate, manilaDate, plural, toWeekday, today } from "./dates";
import { avoidClosure } from "./schedule";
import type { CcData, Focus, Gate, Milestone, Person, Priority, Project, Task } from "./types";

/** Workload: tasks due in the next LOAD_DAYS days (overdue included) per person. */
export const LOAD_DAYS = 7;
/** That many or more is a heavy load (about 2 a working day). */
export const HEAVY_LOAD = 10;
/** That many or fewer (but some) is a light load. */
export const LIGHT_LOAD = 2;
/** An event project made from a workflow (its tasks come from the workflow and follow the calendar). */
export const isAutoEventProject = (pr: Project) => pr.source === "workflow" && !!pr.event;
export const WEIGHT: Record<Priority, number> = { critical: 3, high: 2, normal: 1, low: 0.5 };
const STATUS_RANK = { blocked: 0, in_progress: 1, not_started: 2, done: 3 } as const;

export const isOpen = (t: Task) => t.status !== "done";
export const late = (t: Task) => isOpen(t) && !!t.due && (dayDiff(t.due) ?? 0) < 0;
export const msDone = (m: Milestone) => m.status === "complete" || m.status === "done";
export const firstName = (p: Person | undefined | null) => (p ? p.name.split(" ")[0] : "");

/** Blocked, in progress, not started, done; then priority; then due date. */
export const order = (a: Task, b: Task) =>
  STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
  WEIGHT[b.priority] - WEIGHT[a.priority] ||
  (a.due ?? "9999").localeCompare(b.due ?? "9999");

export type Mode = "admin" | "team";

/** Adds to a list in a map (one pass, no copying). */
function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

export function createModel(data: CcData, mode: Mode) {
  const now = today();
  const people = [...data.people]
    .filter((p) => p.active)
    .sort((a, b) => a.name.localeCompare(b.name));
  const personById = new Map(data.people.map((p) => [p.id, p]));
  const projectById = new Map(data.projects.map((p) => [p.id, p]));
  const milestoneById = new Map(data.milestones.map((m) => [m.id, m]));
  const showRestricted = mode === "admin" && data.isAdmin;
  const visible = <T extends { restricted: boolean }>(x: T) => showRestricted || !x.restricted;

  const person = (id: string | null | undefined) => (id ? personById.get(id) : undefined);
  const project = (id: string | null | undefined) => (id ? projectById.get(id) : undefined);
  const milestone = (id: string | null | undefined) => (id ? milestoneById.get(id) : undefined);

  // ----- Scheduling ("Future work") -----
  const leadDays = (pr: Project | undefined) => {
    const v = pr?.activation_lead_days;
    return v === null || v === undefined || Number.isNaN(Number(v))
      ? 7
      : Math.min(365, Math.max(0, Number(v)));
  };
  const msActiveFrom = (m: Milestone | undefined): { date: string; src: string } | null => {
    if (!m) return null;
    if (m.active_from) return { date: m.active_from, src: "Set on the milestone" };
    if (m.work_start) {
      const l = leadDays(project(m.project_id));
      const raw = addDays(m.work_start, -l);
      const date = toWeekday(raw);
      return {
        date,
        src: `${l} days before work starts (${fmtDate(m.work_start)})${date !== raw ? ", moved off the weekend" : ""}`,
      };
    }
    return null;
  };
  // Repeating tasks (e.g. annual ones, made up to a year ahead) only become work 7 days before they're due.
  const REPEAT_LEAD = 7;
  const repeatActiveFrom = (t: Task): { date: string; src: string } | null => {
    if (!t.recurring_id || !t.due) return null;
    const raw = addDays(t.due, -REPEAT_LEAD);
    return { date: toWeekday(raw), src: `Repeating task: ${REPEAT_LEAD} days before it's due` };
  };
  // Never while the office is closed: a start date in a closure moves to the last working day before it.
  const offClosure = (a: { date: string; src: string } | null) => {
    if (!a) return null;
    const date = avoidClosure(a.date);
    return date === a.date ? a : { date, src: `${a.src}, moved off the office closure` };
  };
  const activation = (t: Task) =>
    offClosure(
      t.active_from
        ? { date: t.active_from, src: "Set on this task" }
        : (repeatActiveFrom(t) ?? msActiveFrom(milestone(t.milestone_id))),
    );
  const mustShow = (t: Task) => {
    const n = dayDiff(t.due);
    return (
      late(t) ||
      t.status === "blocked" ||
      t.follow_up?.kind === "decision" ||
      (n !== null && n <= 7)
    );
  };
  const isScheduled = (t: Task) => {
    const a = activation(t);
    return isOpen(t) && !!a && a.date > now && !mustShow(t);
  };
  const msScheduled = (m: Milestone) => {
    const a = msActiveFrom(m);
    return !!a && a.date > now && !msDone(m);
  };

  // ----- Steps: a main task broken into sequential steps -----
  // Each step is an ordinary task in its owner's lists. The main task is a container: it's only shown to
  // admins (Projects and Sequences), and it's left out of counts and worklists so work isn't counted twice.
  const allTasks = data.tasks.filter(visible);
  const taskById = new Map(data.tasks.map((t) => [t.id, t]));
  const stepsByParent = new Map<string, Task[]>();
  for (const t of allTasks) if (t.parent_id) push(stepsByParent, t.parent_id, t);
  for (const list of stepsByParent.values())
    list.sort(
      (a, b) =>
        (a.step_order ?? 0) - (b.step_order ?? 0) || a.created_at.localeCompare(b.created_at),
    );
  const stepsOf = (id: string) => stepsByParent.get(id) ?? [];
  const isMain = (t: Task) => stepsOf(t.id).length > 0;
  const mainOf = (t: Task) => (t.parent_id ? taskById.get(t.parent_id) : undefined);
  const prereqIds = new Map<string, string[]>();
  for (const d of data.deps) push(prereqIds, d.task_id, d.depends_on);
  /** The steps this one waits for (removed ones don't count). */
  const prereqs = (t: Task) =>
    (prereqIds.get(t.id) ?? [])
      .map((id) => taskById.get(id))
      .filter((x): x is Task => !!x && !x.removed);
  /** Unfinished prerequisites: while there are any, the step is locked. */
  const waitingFor = (t: Task) => (isOpen(t) ? prereqs(t).filter(isOpen) : []);
  // Gates: another team's steps our tasks wait for. They're never tasks, so they're in no list or count.
  const gateById = new Map(data.gates.map((g) => [g.id, g]));
  const gateIdsOf = new Map<string, string[]>();
  for (const l of data.taskGates)
    gateIdsOf.set(l.task_id, [...(gateIdsOf.get(l.task_id) ?? []), l.gate_id]);
  const gatesOf = (t: Task) =>
    (gateIdsOf.get(t.id) ?? []).map((id) => gateById.get(id)).filter((g): g is Gate => !!g);
  const pendingGates = (t: Task) =>
    isOpen(t) ? gatesOf(t).filter((g) => g.status !== "confirmed") : [];
  const projectGates = (projectId: string) =>
    data.gates
      .filter((g) => g.project_id === projectId)
      .sort((a, b) => a.name.localeCompare(b.name));
  const isLocked = (t: Task) => waitingFor(t).length > 0 || pendingGates(t).length > 0;
  const evidenceByTask = new Map<string, CcData["evidence"]>();
  for (const e of data.evidence) push(evidenceByTask, e.task_id, e);
  const evidenceOf = (id: string) =>
    [...(evidenceByTask.get(id) ?? [])].sort((a, b) => a.at.localeCompare(b.at));
  const hasEvidence = (t: Task) =>
    !t.evidence ||
    evidenceOf(t.id).some(
      (e) =>
        (t.evidence !== "note" && (!!e.url?.trim() || !!e.file_path)) ||
        (t.evidence !== "link" && !!e.note?.trim()),
    );

  /** Timing of a step: when it could start against the plan, how late it was, and how much of that was its own. */
  const stepTiming = (t: Task) => {
    const pre = prereqs(t);
    // Planned start: when its last prerequisite was due (the plan assumes they finish on time).
    const plannedStart =
      pre
        .map((p) => p.due)
        .filter((d): d is string => !!d)
        .sort()
        .pop() ?? null;
    const activated = t.activated_at ? t.activated_at.slice(0, 10) : null;
    const activatedDay = t.activated_at ? manilaDate(t.activated_at) : null;
    const startBy = activatedDay ?? (pre.length && isLocked(t) ? now : null);
    const activationDelay =
      plannedStart && startBy ? Math.max(0, -(dayDiff(plannedStart, startBy) ?? 0)) : 0;
    const endDay = t.status === "done" ? manilaDate(t.completed_at) : now;
    const lateBy = t.due && endDay ? Math.max(0, -(dayDiff(t.due, endDay) ?? 0)) : 0;
    const ownDelay = Math.max(0, lateBy - activationDelay);
    const waited =
      t.activated_at && pre.length
        ? Math.max(0, -(dayDiff(manilaDate(t.created_at)!, activatedDay!) ?? 0))
        : null;
    return { plannedStart, activated, activationDelay, lateBy, ownDelay, waited };
  };
  /** The step that caused a step's delay: follow late prerequisites back to the first one that was late itself. */
  const delayCause = (t: Task, seen = new Set<string>()): Task | null => {
    if (seen.has(t.id)) return null;
    seen.add(t.id);
    const tm = stepTiming(t);
    if (tm.activationDelay <= 0) return tm.ownDelay > 0 ? t : null;
    const culprit = prereqs(t)
      .filter((p) => stepTiming(p).lateBy > 0)
      .sort((a, b) => stepTiming(b).lateBy - stepTiming(a).lateBy)[0];
    if (!culprit) return tm.ownDelay > 0 ? t : null;
    return delayCause(culprit, seen) ?? culprit;
  };

  const tasks = allTasks.filter((t) => !isMain(t));
  const workTaskById = new Map(tasks.map((t) => [t.id, t]));
  const mainTasks = allTasks.filter(isMain);
  const milestones = data.milestones.filter((m) => visible(m) && m.status !== "cancelled");
  const projects = data.projects.filter(visible).sort((a, b) => a.name.localeCompare(b.name));

  /** A person's working list: their tasks that aren't scheduled for later (done included). */
  const tasksByPerson = new Map<string, Task[]>();
  for (const t of tasks) if (t.person_id) push(tasksByPerson, t.person_id, t);
  const tasksOf = (pid: string) => (tasksByPerson.get(pid) ?? []).filter((t) => !isScheduled(t));
  const milestonesOf = (pid: string) =>
    milestones.filter((m) => m.owner_id === pid && !msScheduled(m));
  const scheduledTasks = () =>
    tasks
      .filter(isScheduled)
      .sort(
        (a, b) =>
          activation(a)!.date.localeCompare(activation(b)!.date) ||
          (a.due ?? "9999").localeCompare(b.due ?? "9999"),
      );
  /** Scheduled tasks that start within the next `days` days (the "Coming up" count). */
  const startingWithin = (days: number) => {
    const until = addDays(now, days);
    return scheduledTasks().filter((t) => activation(t)!.date <= until);
  };

  // ----- People -----
  const stats = (pid: string) => {
    const all = tasksOf(pid);
    const open = all.filter(isOpen);
    const within = (t: Task, max: number) => {
      const n = dayDiff(t.due);
      return n !== null && n >= 0 && n <= max;
    };
    return {
      all,
      open: open.length,
      ns: open.filter((t) => t.status === "not_started").length,
      ip: open.filter((t) => t.status === "in_progress").length,
      bl: open.filter((t) => t.status === "blocked").length,
      done14: all.filter((t) => t.status === "done" && (dayDiff(t.completed_at) ?? -999) >= -14)
        .length,
      overdue: open.filter(late),
      week: open.filter((t) => within(t, 7)),
      hi: open.filter((t) => t.priority === "critical" || t.priority === "high"),
      // Load: open tasks due in the next 7 days, overdue ones included (they're due now).
      load: open.filter((t) => {
        const n = dayDiff(t.due);
        return n !== null && n <= LOAD_DAYS;
      }).length,
    };
  };
  // Load is a fixed number per person, the same for everyone: what's due in the next 7 days (overdue
  // included). Heavy: HEAVY_LOAD or more; light: LIGHT_LOAD or fewer.
  const loadLabel = (l: number): [string, "none" | "light" | "mod" | "heavy"] => {
    if (l === 0) return ["Nothing due this week", "none"];
    const due = `${l} due`;
    if (l >= HEAVY_LOAD) return [`Heavy · ${due}`, "heavy"];
    if (l <= LIGHT_LOAD) return [`Light · ${due}`, "light"];
    return [`Normal · ${due}`, "mod"];
  };
  const maxLoad = () => Math.max(HEAVY_LOAD, ...people.map((p) => stats(p.id).load));

  // ----- Today's focus -----
  const score = (t: Task) => {
    let s = 0;
    const why: string[] = [];
    const n = dayDiff(t.due);
    if (n !== null) {
      if (n < 0) {
        s += 100 + Math.min(-n, 30);
        why.push(n === -1 ? "Overdue 1 day" : `Overdue ${-n} days`);
      } else if (n <= 2) {
        s += 60;
        why.push(n === 0 ? "Due today" : n === 1 ? "Due tomorrow" : "Due in 2 days");
      } else if (n <= 7) {
        s += 35;
        why.push("Due this week");
      } else if (n <= 14) {
        s += 15;
        why.push("Due within 2 weeks");
      }
    }
    if (t.priority === "critical") {
      s += 50;
      why.push("Critical");
    } else if (t.priority === "high") {
      s += 30;
      why.push("High priority");
    } else if (t.priority === "low") s -= 10;
    if (t.status === "in_progress") {
      s += 20;
      why.push("Already in progress");
    }
    if (t.milestone_id) {
      s += 10;
      why.push("Part of a milestone");
    }
    return { s, why: why.length ? why : ["Next in line (no due date or priority set)"] };
  };
  const suggested = (pid: string) => {
    const list = tasksOf(pid)
      .filter((t) => (t.status === "not_started" || t.status === "in_progress") && !isLocked(t))
      .map((t) => ({ t, ...score(t) }))
      .sort((a, b) => b.s - a.s || (a.t.due ?? "9999").localeCompare(b.t.due ?? "9999"));
    const strong = list.filter((x) => x.s >= 30).length;
    const n = list.length <= 3 ? list.length : Math.min(5, Math.max(3, strong));
    return list.slice(0, n);
  };
  const chosenFocus = (pid: string): Focus | undefined =>
    data.focus.find((f) => f.person_id === pid && f.date === now);
  /** The focus list: the person's chosen tasks for today (open, theirs, visible), else the suggestion. */
  const focusFor = (pid: string) => {
    const chosen = chosenFocus(pid);
    if (chosen && Array.isArray(chosen.ids)) {
      const items = chosen.ids
        .map((id) => workTaskById.get(id))
        .filter((t): t is Task => !!t && t.person_id === pid && isOpen(t) && !isScheduled(t))
        .slice(0, 5);
      return { items, chosen, suggestedIds: new Set(suggested(pid).map((x) => x.t.id)) };
    }
    const s = suggested(pid);
    return {
      items: s.map((x) => x.t),
      chosen,
      suggestedIds: new Set(s.map((x) => x.t.id)),
      why: new Map(s.map((x) => [x.t.id, x.why])),
    };
  };

  // ----- Projects -----
  // Looked up once here, not scanned again for every project and row.
  const tasksByProject = new Map<string, Task[]>();
  for (const t of tasks) if (t.project_id) push(tasksByProject, t.project_id, t);
  const msByProject = new Map<string, Milestone[]>();
  for (const ms of milestones) if (ms.project_id) push(msByProject, ms.project_id, ms);
  for (const list of msByProject.values())
    list.sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
  const projTasks = (id: string) => [...(tasksByProject.get(id) ?? [])];
  const projMs = (id: string) => [...(msByProject.get(id) ?? [])];
  // Notes for a task (oldest first) or project (newest first).
  const notesByTask = new Map<string, CcData["notes"]>();
  const notesByProject = new Map<string, CcData["notes"]>();
  for (const n of data.notes) {
    if (n.task_id) push(notesByTask, n.task_id, n);
    if (n.project_id) push(notesByProject, n.project_id, n);
  }
  const taskNotes = (id: string) =>
    [...(notesByTask.get(id) ?? [])].sort((a, b) => a.at.localeCompare(b.at));
  const projectNotes = (id: string) =>
    [...(notesByProject.get(id) ?? [])].sort((a, b) => b.at.localeCompare(a.at));

  const counts = (ts: Task[]) => {
    const done = ts.filter((t) => t.status === "done").length;
    return {
      total: ts.length,
      done,
      in_progress: ts.filter((t) => t.status === "in_progress").length,
      not_started: ts.filter((t) => t.status === "not_started").length,
      blocked: ts.filter((t) => t.status === "blocked").length,
      overdue: ts.filter(late).length,
      pct: ts.length ? Math.round((done / ts.length) * 100) : null,
    };
  };
  const gaps = (pr: Project) => {
    const g: string[] = [];
    // Event projects made from a workflow run by their tasks: no outcome, lead or status review to fill in.
    const auto = isAutoEventProject(pr);
    if (!pr.goal && !auto) g.push("No outcome written");
    if (!pr.lead_id && !auto) g.push("No lead");
    if (!pr.start) g.push("No start date");
    if (!pr.target) g.push("No end date");
    if (!projMs(pr.id).length) g.push("No milestones");
    if (!projTasks(pr.id).length) g.push("No tasks");
    if ((!pr.health || !pr.health_reviewed) && !auto) g.push("Status not reviewed");
    return g;
  };
  const tasksByMilestone = new Map<string, Task[]>();
  for (const t of tasks) if (t.milestone_id) push(tasksByMilestone, t.milestone_id, t);
  const msTasks = (mid: string) => [...(tasksByMilestone.get(mid) ?? [])];
  const msAtRisk = (m: Milestone) => {
    const c = counts(msTasks(m.id));
    const n = dayDiff(m.due);
    return !msDone(m) && n !== null && n <= 7 && (c.total === 0 || c.done < c.total);
  };

  /** "Project › Milestone", or "day-to-day" for tasks outside a project. */
  const where = (t: Task) => {
    const pr = project(t.project_id);
    const ms = milestone(t.milestone_id);
    if (pr && ms) return `${pr.name} › ${ms.name}`;
    if (pr) return pr.name;
    if (ms) return `Milestone: ${ms.name} (no project yet)`;
    return "No project yet · day-to-day";
  };

  const dueText = (t: Task) => {
    if (t.status === "done") {
      const tm = t.due && t.completed_at ? stepTiming(t) : null;
      return t.completed_at
        ? `Done ${fmtDate(t.completed_at)}${tm?.lateBy ? ` · ${plural(tm.lateBy, "day")} late` : ""}`
        : "Done";
    }
    if (!t.due) return "No due date";
    const n = dayDiff(t.due)!;
    if (n < 0 && t.needs_confirmation) return `Past due ${fmtDate(t.due)} · needs confirmation`;
    if (n < 0)
      return `Overdue ${n === -1 ? "1 day" : `${-n} days`} (${fmtDate(t.due)})${t.revised_due ? ` · revised to ${fmtDate(t.revised_due)}` : ""}`;
    if (n === 0) return "Due today";
    if (n === 1) return "Due tomorrow";
    return `Due ${fmtDate(t.due)}`;
  };

  return {
    startingWithin,
    taskNotes,
    projectNotes,
    now,
    data,
    mode,
    people,
    tasks,
    milestones,
    projects,
    person,
    project,
    milestone,
    leadDays,
    msActiveFrom,
    activation,
    mustShow,
    isScheduled,
    msScheduled,
    tasksOf,
    milestonesOf,
    scheduledTasks,
    stats,
    loadLabel,
    maxLoad,
    suggested,
    chosenFocus,
    focusFor,
    projTasks,
    projMs,
    counts,
    gaps,
    msTasks,
    msAtRisk,
    where,
    dueText,
    allTasks,
    mainTasks,
    stepsOf,
    isMain,
    mainOf,
    prereqs,
    waitingFor,
    gatesOf,
    pendingGates,
    projectGates,
    isLocked,
    evidenceOf,
    hasEvidence,
    stepTiming,
    delayCause,
  };
}

export type Model = ReturnType<typeof createModel>;
