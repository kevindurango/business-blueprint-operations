// Approving reviewed workflows into projects, and applying calendar event changes.
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetch-all";
import type { Actor } from "./data";
import { addDays, fmtDate, toWeekday, today } from "./dates";
import {
  AUTO_TIERS,
  autoApproved,
  eventChange,
  eventProjectRename,
  includedKeys,
  leaveMove,
  loadEventData,
  needsWorkflowDate,
  proposal,
  roleInfo,
  srcLabel,
  tierOf,
  typeOfEvent,
  WORKFLOWS_FROM,
  type CalEvent,
  type EventChange,
  type EventRef,
  type EventSettings,
  type Proposal,
  type Workflow,
} from "./events";
import { avoidClosure, leaveByPerson, leaveText, type LeaveByPerson } from "./schedule";
import type { Person, Project, Task } from "./types";

const db = supabase as unknown as SupabaseClient;

function check(res: { error: { message: string } | null }) {
  if (res.error) throw new Error(res.error.message);
}

/** What the admin chose while reviewing a generated workflow. */
export interface ApprovalChoices {
  /** Step key → person id ("" = leave unassigned). Steps not listed go to the person in the step's role. */
  owners: Record<string, string>;
  /** Step key → true to leave the step out. */
  excluded: Record<string, boolean>;
  lead_days: number;
}

export async function saveEventSettings(settings: EventSettings) {
  check(
    await db
      .from("cc_settings")
      .upsert(
        { key: "eventtypes", value: settings, updated_at: new Date().toISOString() },
        { onConflict: "key" },
      ),
  );
}

/** Create the project, its stage milestones and dated tasks. Ids are fixed (wf-<key>…), so a retry never
 *  duplicates anything. Steps whose original date has already passed are flagged "needs confirmation". */
export async function approveEvent(
  a: Actor,
  ref: EventRef,
  p: Proposal,
  draft: ApprovalChoices,
  leadId: string | null,
  leave?: LeaveByPerson,
  nameOf: (personId: string) => string = () => "The assignee",
  /** Automatic tasks: each task becomes active this many days before it's due (instead of by stage). */
  taskLeadDays?: number,
  /** Only create these tasks (by key), e.g. a session added to an approved month. */
  only?: Set<string>,
) {
  const now = new Date().toISOString();
  const projectId = `wf-${p.key}`;
  const last = p.sessions[p.sessions.length - 1];
  const ev = p.event;
  const description = `Generated from the ${p.wf.label} workflow for the calendar event "${ev.title}" (${ev.start}${ev.end && ev.end !== ev.start ? ` to ${ev.end}` : ""}).`;
  check(
    await db.from("cc_projects").upsert(
      {
        id: projectId,
        name: p.name.slice(0, 160),
        goal: "",
        description,
        lead_id: leadId,
        start: p.sessions[0].start,
        target: ev.end || last.start,
        status: "active",
        priority: "normal",
        source: "workflow",
        workflow: p.wfId,
        event: {
          key: p.wf.monthly || p.wf.group ? p.key : ev.key,
          title: ev.title,
          start: ev.start,
          end: ev.end,
          source: "Calendar",
        },
        activation_lead_days: draft.lead_days,
        restricted: false,
        updated_by: a.byLabel,
      },
      { onConflict: "id", ignoreDuplicates: true },
    ),
  );
  const milestones: Record<string, unknown>[] = [];
  const tasks: Record<string, unknown>[] = [];
  const leaveNotes = new Map<string, string>();
  const today_ = today();
  // A subtask is only made when its main task is too.
  const keepAll = includedKeys(
    p.stages.flatMap((s) => s.tasks),
    draft.excluded,
  );
  const keep = only ? new Set([...keepAll].filter((k) => only.has(k))) : keepAll;
  const stepOrder = new Map<string, number>();
  for (const stage of p.stages) {
    const inc = stage.tasks.filter((t) => keep.has(t.key));
    if (!inc.length) continue;
    const msId = `${projectId}-m${stage.index + 1}`;
    const dated = inc
      .map((t) => t.due)
      .filter((d): d is string => !!d)
      .sort();
    milestones.push({
      id: msId,
      project_id: projectId,
      name: stage.name.slice(0, 160),
      description: "",
      deliverable: "",
      owner_id: null,
      due: dated[dated.length - 1] ?? null,
      work_start: dated[0] ?? null,
      active_from: null,
      status: "not_started",
      sort: stage.index,
      restricted: false,
      source: "workflow",
      updated_by: a.byLabel,
    });
    for (const t of inc) {
      const id = `${projectId}-${t.key}`;
      // The admin's choice wins ("" = leave unassigned); otherwise the person in the step's role.
      const personId = t.key in draft.owners ? draft.owners[t.key] || null : t.defaultOwner;
      // The milestone keeps the rule's dates; only this task's deadline moves off the assignee's leave.
      const lm = leaveMove(t, personId, leave);
      const due = lm?.due ?? t.due;
      if (lm?.leave && t.due)
        leaveNotes.set(
          id,
          `Due brought forward from ${fmtDate(t.due)} to ${fmtDate(due)}: ${leaveText(nameOf(personId!), lm.leave)}`,
        );
      tasks.push({
        id,
        title: t.title.slice(0, 300),
        description: t.desc.slice(0, 4000),
        person_id: personId,
        created_by: leadId,
        project_id: projectId,
        milestone_id: msId,
        due,
        original_due: t.due,
        ...(taskLeadDays !== undefined && due
          ? { active_from: avoidClosure(toWeekday(addDays(due, -taskLeadDays))) }
          : {}),
        revised_due: null,
        status: "not_started",
        priority: "normal",
        restricted: false,
        needs_confirmation: !!due && due < today_,
        owner_role: t.roleTitle || t.ownerRole || null,
        component: t.comp || null,
        source_ref: t.src || null,
        source_label: srcLabel(ref, t.src) || null,
        source_flag: null, // workflows win over the old sheet notes
        rule: t.rule,
        due_rule: { ...t.when, session: t.session },
        ...(t.parentKey
          ? {
              parent_id: `${projectId}-${t.parentKey}`,
              step_order: stepOrder
                .set(t.parentKey, (stepOrder.get(t.parentKey) ?? 0) + 1)
                .get(t.parentKey),
            }
          : {}),
        source: "workflow",
        updated_by: a.byLabel,
      });
    }
  }
  if (milestones.length)
    check(
      await db
        .from("cc_milestones")
        .upsert(milestones, { onConflict: "id", ignoreDuplicates: true }),
    );
  if (tasks.length)
    check(await db.from("cc_tasks").upsert(tasks, { onConflict: "id", ignoreDuplicates: true }));
  // Our own prerequisites become task links; another team's steps become gates (not tasks).
  const made = p.stages.flatMap((s) => s.tasks).filter((t) => keep.has(t.key));
  const madeKeys = new Set(made.map((t) => t.key));
  const tid = (key: string) => `${projectId}-${key}`;
  const neededGates = new Set(made.flatMap((t) => t.needs));
  const gates = (p.wf.gates ?? [])
    .filter((g) => neededGates.has(g.id))
    .map((g) => ({ id: tid(g.id), project_id: projectId, name: g.name, source: g.src ?? "" }));
  if (gates.length)
    check(await db.from("cc_gates").upsert(gates, { onConflict: "id", ignoreDuplicates: true }));
  const gateIds = new Set(gates.map((g) => g.id));
  const gateLinks = made.flatMap((t) =>
    t.needs
      .filter((g) => gateIds.has(tid(g)))
      .map((g) => ({ task_id: tid(t.key), gate_id: tid(g) })),
  );
  if (gateLinks.length)
    check(
      await db
        .from("cc_task_gates")
        .upsert(gateLinks, { onConflict: "task_id,gate_id", ignoreDuplicates: true }),
    );
  // Links between the tasks made now, and (when only some are added, e.g. a new session's) between them and
  // the project's existing tasks: a new session's step waits for an existing once-a-month step, and an
  // existing once-a-month step (e.g. the month's reminder) also waits for the new session's step.
  const existing = new Set<string>();
  if (only) {
    const rows = await fetchAll<{ id: string }>((from, to) =>
      db.from("cc_tasks").select("id").eq("project_id", projectId).order("id").range(from, to),
    );
    check(rows);
    for (const r of rows.data) existing.add(r.id.slice(projectId.length + 1));
  }
  const present = (k: string) => madeKeys.has(k) || (keepAll.has(k) && existing.has(k));
  const taskLinks = p.stages
    .flatMap((s) => s.tasks)
    .filter((t) => present(t.key))
    .flatMap((t) =>
      t.after
        // An existing task only gains a link to a new session's task (never to a step newly added to the
        // workflow, so editing a workflow doesn't make work already under way wait).
        .filter(
          (k) =>
            present(k) &&
            (madeKeys.has(t.key) || (madeKeys.has(k) && /-\d{4}-\d{2}-\d{2}$/.test(k))),
        )
        .map((k) => ({ task_id: tid(t.key), depends_on: tid(k) })),
    );
  if (taskLinks.length)
    check(
      await db
        .from("cc_task_deps")
        .upsert(taskLinks, { onConflict: "task_id,depends_on", ignoreDuplicates: true }),
    );
  // History only for rows that don't have any yet (so a retried approval doesn't log twice).
  const { data: logged } = await db
    .from("cc_activity")
    .select("task_id")
    .in(
      "task_id",
      tasks.map((t) => t.id as string),
    );
  const seen = new Set(((logged ?? []) as { task_id: string }[]).map((r) => r.task_id));
  const entries = tasks
    .filter((t) => !seen.has(t.id as string))
    .flatMap((t) => [
      {
        task_id: t.id,
        text: `Created from the ${p.wf.label} workflow${t.source_label ? ` (${t.source_label})` : ""}`,
        by_label: a.byLabel,
        as_admin: true,
      },
      ...(leaveNotes.has(t.id as string)
        ? [
            {
              task_id: t.id,
              text: leaveNotes.get(t.id as string)!,
              by_label: a.byLabel,
              as_admin: true,
            },
          ]
        : []),
    ]);
  if (entries.length) check(await db.from("cc_activity").insert(entries));
  const { count } = await db
    .from("cc_activity")
    .select("id", { count: "exact", head: true })
    .eq("project_id", projectId);
  if (!count)
    check(
      await db.from("cc_activity").insert({
        project_id: projectId,
        text: `Created from the ${p.wf.label} workflow (reviewed and approved)`,
        by_label: a.byLabel,
        as_admin: true,
      }),
    );
  // Record the approval and the choices made, so the event shows as done and isn't offered again (not when only
  // adding a new session's tasks to a project approved earlier).
  if (!only)
    check(
      await db.from("cc_event_drafts").upsert(
        {
          key: p.key,
          status: "approved",
          event_key: p.event.key,
          workflow: p.wfId,
          owners: draft.owners,
          excluded: draft.excluded,
          lead_days: draft.lead_days,
          created_by: a.byLabel,
          project_id: projectId,
          approved_at: now,
        },
        { onConflict: "key" },
      ),
    );
  return projectId;
}

async function logProject(a: Actor, projectId: string, text: string) {
  check(
    await db.from("cc_activity").insert({
      project_id: projectId,
      text: text.slice(0, 600),
      by_label: a.byLabel,
      as_admin: true,
    }),
  );
}

/** Apply a moved event: recalculate open rule-based tasks (done tasks and agreed revised targets untouched),
 *  refresh stage milestones and the project's dates, and record the new event details. */
export async function applyEventChange(
  a: Actor,
  ch: EventChange,
  allTasks: Task[],
  nameOf: (personId: string) => string = () => "The assignee",
) {
  const ev = ch.to as CalEvent;
  const now = today();
  for (const r of ch.recalc) {
    check(
      await db
        .from("cc_tasks")
        .update({
          due: r.to,
          original_due: r.rule,
          needs_confirmation: !!r.to && r.to < now,
          updated_by: a.byLabel,
        })
        .eq("id", r.task.id),
    );
    check(
      await db.from("cc_activity").insert({
        task_id: r.task.id,
        by_label: a.byLabel,
        as_admin: true,
        text:
          `Event moved: due date recalculated from ${r.from ? fmtDate(r.from) : "none"} to ${r.to ? fmtDate(r.to) : "date to confirm"}` +
          (r.leave?.leave && r.rule
            ? ` (brought forward from ${fmtDate(r.rule)}: ${leaveText(nameOf(r.task.person_id!), r.leave.leave)})`
            : ""),
      }),
    );
  }
  // Stage milestones span their tasks' rule dates (a deadline brought forward for leave doesn't move them).
  const newDue = new Map(ch.recalc.map((r) => [r.task.id, r.rule]));
  const byMs = new Map<string, string[]>();
  for (const t of allTasks.filter((x) => x.project_id === ch.project.id && x.milestone_id)) {
    const d = newDue.has(t.id) ? newDue.get(t.id) : (t.original_due ?? t.due);
    if (d) byMs.set(t.milestone_id!, [...(byMs.get(t.milestone_id!) ?? []), d]);
  }
  for (const [msId, ds] of byMs) {
    ds.sort();
    check(
      await db
        .from("cc_milestones")
        .update({ work_start: ds[0], due: ds[ds.length - 1], updated_by: a.byLabel })
        .eq("id", msId)
        .eq("source", "workflow"),
    );
  }
  check(
    await db
      .from("cc_projects")
      .update({
        start: ev.start,
        target: ev.end || ev.start,
        updated_by: a.byLabel,
        event: { ...ch.project.event, title: ev.title, start: ev.start, end: ev.end },
        ...newName(ch.project, ev),
      })
      .eq("id", ch.project.id),
  );
  await logProject(
    a,
    ch.project.id,
    `Calendar event moved from ${fmtDate(ch.from.start)}${ch.from.end ? `–${fmtDate(ch.from.end)}` : ""} to ${fmtDate(ev.start)}${ev.end ? `–${fmtDate(ev.end)}` : ""}: ${ch.recalc.length} task date(s) recalculated, ${ch.flagged.length} left as they were`,
  );
}

/** The project's new name when its event moved or was renamed (only automatic "title · date" names). */
function newName(pr: Project, ev: { title: string; start: string; end?: string | null }) {
  const name = pr.event ? eventProjectRename(pr, { ...ev, key: pr.event.key }) : null;
  return name ? { name } : {};
}

/** Accept the calendar's new event details without changing any task dates. */
export async function acknowledgeEventChange(a: Actor, ch: EventChange) {
  const ev = ch.to;
  if (!ev) return;
  check(
    await db
      .from("cc_projects")
      .update({
        event: { ...ch.project.event, title: ev.title, start: ev.start, end: ev.end },
        updated_by: a.byLabel,
        ...newName(ch.project, ev),
      })
      .eq("id", ch.project.id),
  );
  await logProject(
    a,
    ch.project.id,
    ch.kind === "renamed"
      ? `Calendar event renamed to "${ev.title}"`
      : "Calendar event change noted; task dates kept as they were",
  );
}

/** The event was removed from the calendar: put the project on hold (nothing is deleted) and unlink it. */
export async function holdForRemovedEvent(a: Actor, ch: EventChange, hold: boolean) {
  check(
    await db
      .from("cc_projects")
      .update({
        ...(hold ? { status: "on_hold" } : {}),
        event: { ...ch.project.event, key: `removed:${ch.project.event!.key}` },
        updated_by: a.byLabel,
      })
      .eq("id", ch.project.id),
  );
  await logProject(
    a,
    ch.project.id,
    hold
      ? "Calendar event removed: project put on hold"
      : "Calendar event removed: project kept active",
  );
}

/** Copy a reference (2027) event into the calendar as a team event visible in every calendar. */
export async function addRefEventToCalendar(
  ev: { key: string; title: string; start: string; end?: string },
  category: string,
  dayCategories: string[] | null,
) {
  const id = `custom-ref-${ev.key}`;
  check(
    await db.from("custom_events").insert({
      id,
      series_id: id,
      title: ev.title,
      date: ev.start,
      end_date: ev.end ?? null,
      time: "All day",
      location: "",
      category,
      day_categories: dayCategories,
      description: "Added from the Command Centre's 2027 event reference (Master Calendar V2).",
    }),
  );
}

/** One-click approval of a new event: save a draft with the role-based owners, then approve it. */
/** One-click approve: every step goes to the person in its role, with the default activation lead. */
export async function approveWithRoles(
  a: Actor,
  ref: EventRef,
  p: Proposal,
  leadId: string | null,
  leave?: LeaveByPerson,
  nameOf?: (personId: string) => string,
) {
  return approveEvent(a, ref, p, { owners: {}, excluded: {}, lead_days: 7 }, leadId, leave, nameOf);
}

export async function saveRole(
  id: string | null,
  fields: {
    title?: string;
    person_id?: string | null;
    backup_person_id?: string | null;
    active?: boolean;
    sort?: number;
  },
) {
  const res = id
    ? await db.from("cc_roles").update(fields).eq("id", id)
    : await db.from("cc_roles").insert(fields);
  if (res.error?.code === "23505") throw new Error("There's already a role with that title.");
  check(res);
}

export async function setStepRole(workflow: string, stepId: string, roleId: string | null) {
  if (roleId)
    check(
      await db
        .from("cc_step_roles")
        .upsert({ workflow, step_id: stepId, role_id: roleId }, { onConflict: "workflow,step_id" }),
    );
  else
    check(await db.from("cc_step_roles").delete().eq("workflow", workflow).eq("step_id", stepId));
}

// ----- Workflow editor (admins; every change is checked and logged by the database) -----

export interface WorkflowChange {
  id: number;
  workflow: string;
  action: "create" | "save" | "restore" | "delete" | "link";
  summary: string;
  previous: unknown;
  by_label: string;
  at: string;
}

/** Create (baseRev null) or save a workflow. Refused if someone else saved it since baseRev. */
export async function saveWorkflow(
  id: string,
  wf: Workflow,
  baseRev: number | null,
  summary: string,
  copyRolesFrom?: string,
  /** step id → role id for every step; saved with the workflow, so a restore puts them back too. */
  roles?: Record<string, string>,
) {
  const { data, error } = await db.rpc("cc_save_workflow", {
    p_id: id,
    p_workflow: wf,
    p_base_rev: baseRev,
    p_summary: summary,
    p_copy_roles_from: copyRolesFrom ?? null,
    p_roles: roles ?? null,
  });
  if (error) throw new Error(error.message);
  return data as number;
}

/** Approve (or stop) automatic tasks for a workflow's current version. */
export async function setWorkflowAuto(id: string, on: boolean) {
  check(await db.rpc("cc_set_workflow_auto", { p_id: id, p_on: on }));
}

export async function setTypeWorkflow(typeId: string, workflowId: string | null) {
  check(await db.rpc("cc_set_type_workflow", { p_type: typeId, p_workflow: workflowId }));
}

export async function restoreWorkflow(historyId: number) {
  check(await db.rpc("cc_restore_workflow", { p_history_id: historyId }));
}

export async function deleteWorkflow(id: string, baseRev: number) {
  check(await db.rpc("cc_delete_workflow", { p_id: id, p_base_rev: baseRev }));
}

export async function workflowHistory(id: string): Promise<WorkflowChange[]> {
  const { data, error } = await db
    .from("cc_workflow_history")
    .select("id,workflow,action,summary,previous,by_label,at")
    .eq("workflow", id)
    .order("at", { ascending: false })
    .limit(25);
  if (error) return [];
  return (data ?? []) as WorkflowChange[];
}

// ----- Keeping event projects in step with the calendar (runs for Command Centre admins) -----

/** Marks tasks the calendar took away (a session moved or cancelled), so they can come back if it returns. */
const CAL_REMOVED = "Calendar: event moved or cancelled";
const sessionOf = (t: Task) => (t.due_rule as { session?: string | null } | null)?.session ?? null;

async function removeForCalendar(a: Actor, ts: Task[], why: string) {
  if (!ts.length) return;
  check(
    await db
      .from("cc_tasks")
      .update({ removed: true, removed_at: new Date().toISOString(), removed_by: CAL_REMOVED })
      .in(
        "id",
        ts.map((t) => t.id),
      ),
  );
  check(
    await db.from("cc_activity").insert(
      ts.map((t) => ({
        task_id: t.id,
        text: `Cancelled: ${why}`,
        by_label: a.byLabel,
        as_admin: true,
      })),
    ),
  );
}

export interface SyncReport {
  /** Event projects created automatically. */
  created: string[];
  /** Tasks added to approved projects (a new session or tour stop, or a step added to an automatic workflow). */
  added: number;
  /** Projects whose event moved (open task dates moved with it). */
  moved: string[];
  /** Projects whose event (or some of its sessions) was cancelled (open tasks cancelled). */
  cancelled: string[];
}

/** Bring event projects in line with the calendar:
 *  - events whose workflow is approved for automatic tasks (small and medium events) get their project and tasks
 *    as soon as they're in the calendar; each task becomes active 7 days before it's due;
 *  - an approved month (or tour) gets tasks for sessions added later, and loses the open tasks of sessions that
 *    were moved away or cancelled;
 *  - a moved event moves its open tasks' dates; a cancelled event cancels its open tasks and the project.
 *  Done tasks are never touched. Safe to run any number of times (task ids are fixed). */
export async function syncEventWorkflows(a: Actor): Promise<SyncReport> {
  const report: SyncReport = { created: [], added: 0, moved: [], cancelled: [] };
  if (!a.isAdmin) return report;
  const data = await loadEventData();
  const ref = data.ref;
  // Nothing to compare against (or the calendar didn't load): change nothing.
  if (!ref || !data.calendar.length) return report;
  const [peopleQ, tasksQ, projectsQ] = await Promise.all([
    db.from("cc_people").select("*"),
    fetchAll((from, to) =>
      db.from("cc_tasks").select("*").eq("source", "workflow").order("id").range(from, to),
    ),
    db.from("cc_projects").select("*").eq("source", "workflow"),
  ]);
  check(peopleQ);
  check(tasksQ);
  check(projectsQ);
  const people = (peopleQ.data ?? []) as Person[];
  const tasks = (tasksQ.data ?? []) as Task[];
  const projects = (projectsQ.data ?? []) as Project[];
  const roles = roleInfo(
    data,
    people.filter((p) => p.active).map((p) => p.id),
  );
  const leave = leaveByPerson(data.leave, people);
  const nameOf = (id: string) =>
    people.find((p) => p.id === id)?.name.split(/\s+/)[0] || "The assignee";
  const now = today();
  const approved = new Map(
    data.drafts.filter((d) => d.status === "approved").map((d) => [d.key, d]),
  );
  const byProject = new Map<string, Task[]>();
  for (const t of tasks)
    byProject.set(t.project_id ?? "", [...(byProject.get(t.project_id ?? "") ?? []), t]);

  // Every 2027 event's proposal (one per project: a month, a tour, or a single event).
  const props = new Map<string, Proposal>();
  for (const e of data.calendar) {
    if (!needsWorkflowDate(e)) continue;
    const p = proposal(ref, data.settings, data.calendar, e, roles);
    if (p && !props.has(p.key)) props.set(p.key, p);
  }

  for (const p of props.values()) {
    const projectId = `wf-${p.key}`;
    const last = p.sessions[p.sessions.length - 1];
    const upcoming = (last.end ?? last.start) >= now;
    const draft = approved.get(p.key);
    if (!draft) {
      // Automatic tasks: the workflow's current version is approved, and the event is small or medium.
      const typeId = typeOfEvent(p.event, data.settings);
      const tier = typeId ? tierOf(ref, data.settings, typeId) : null;
      if (!upcoming || !autoApproved(p.wf) || !tier || !AUTO_TIERS.includes(tier)) continue;
      await approveEvent(
        a,
        ref,
        p,
        { owners: {}, excluded: {}, lead_days: 7 },
        null,
        leave,
        nameOf,
        7,
      );
      report.created.push(p.name);
      continue;
    }
    // Approved already: follow sessions added, moved or cancelled (from today on).
    const mine = byProject.get(projectId) ?? [];
    const starts = new Set(p.sessions.map((s) => s.start));
    const gone = mine.filter((t) => {
      const s = sessionOf(t);
      return !t.removed && t.status !== "done" && !!s && s >= now && !starts.has(s);
    });
    if (gone.length) {
      await removeForCalendar(a, gone, "its session was moved or cancelled in the calendar");
      report.cancelled.push(p.name);
    }
    const expected = new Set(
      [
        ...includedKeys(
          p.stages.flatMap((st) => st.tasks),
          draft.excluded,
        ),
      ].map((k) => `${projectId}-${k}`),
    );
    const back = mine.filter(
      (t) => t.removed && t.removed_by === CAL_REMOVED && expected.has(t.id),
    );
    if (back.length) {
      check(
        await db
          .from("cc_tasks")
          .update({ removed: false, removed_at: null, removed_by: "" })
          .in(
            "id",
            back.map((t) => t.id),
          ),
      );
      report.added += back.length;
    }
    // Sessions with no tasks yet (new ones) get theirs. Steps added to the workflow after approval are only
    // added to automatic projects (small and medium 2027 events whose workflow is approved for automatic tasks),
    // and only where the step's date is still to come; reviewed projects (big events) only get the new steps their
    // workflow lists in "backfill" (e.g. the Round Table Day steps added to the Conference), also future dates only.
    const have = new Set(mine.map((t) => t.id));
    const covered = new Set(mine.map(sessionOf).filter(Boolean));
    const proposed = new Map(
      p.stages.flatMap((st) => st.tasks).map((t) => [`${projectId}-${t.key}`, t]),
    );
    const typeId = typeOfEvent(p.event, data.settings);
    const tier = typeId ? tierOf(ref, data.settings, typeId) : null;
    const automatic = autoApproved(p.wf) && !!tier && AUTO_TIERS.includes(tier);
    const missing = [...expected].filter((id) => {
      const t = proposed.get(id);
      if (have.has(id) || !t) return false;
      if (t.session && t.session >= now && !covered.has(t.session)) return true;
      // Automatic projects get every new step; reviewed ones only the steps the workflow lists to backfill.
      return (automatic || (p.wf.backfill ?? []).includes(t.stepId)) && !!t.due && t.due >= now;
    });
    if (missing.length) {
      await approveEvent(
        a,
        ref,
        p,
        { owners: draft.owners, excluded: draft.excluded, lead_days: draft.lead_days },
        null,
        leave,
        nameOf,
        autoApproved(p.wf) ? 7 : undefined,
        new Set(missing.map((id) => id.slice(projectId.length + 1))),
      );
      report.added += missing.length;
    }
  }

  // Months and tours whose every session is gone (2027 on): cancel their open future tasks.
  for (const d of approved.values()) {
    const m =
      d.key.match(/-month-(\d{4}-\d{2})$/) ??
      d.key.match(/^(?:nztour|austour)-(\d{4}-\d{2}-\d{2})$/);
    if (!m || m[1] < WORKFLOWS_FROM.slice(0, m[1].length) || props.has(d.key)) continue;
    const gone = (byProject.get(`wf-${d.key}`) ?? []).filter(
      (t) => !t.removed && t.status !== "done" && (sessionOf(t) ?? t.due ?? "") >= now,
    );
    if (gone.length) {
      await removeForCalendar(a, gone, "its sessions were cancelled in the calendar");
      report.cancelled.push(d.key);
    }
  }

  // Single events: moved, renamed or cancelled.
  const byKey = new Map(data.calendar.map((e) => [e.key, e]));
  const open = tasks.filter((t) => !t.removed);
  for (const pr of projects) {
    if (!pr.event || pr.status === "completed" || pr.status === "cancelled") continue;
    // A name still showing an old date (the event moved before names followed it): bring it up to date.
    const fixed = eventProjectRename(pr, pr.event);
    if (fixed) {
      check(
        await db.from("cc_projects").update({ name: fixed, updated_by: a.byLabel }).eq("id", pr.id),
      );
      pr.name = fixed;
    }
    const ch = eventChange(pr, open, byKey, leave);
    if (!ch) continue;
    if (ch.kind === "moved") {
      await applyEventChange(a, ch, open, nameOf);
      report.moved.push(pr.name);
    } else if (ch.kind === "renamed") {
      await acknowledgeEventChange(a, ch);
    } else if (ch.kind === "removed") {
      // Only events still to come, and only when the event is really gone from the calendar.
      if ((ch.from.end ?? ch.from.start) < now) continue;
      const key = pr.event.key;
      const still = await db
        .from("custom_events")
        .select("id")
        .or(`id.eq."${key}",series_id.eq."${key}"`)
        .limit(1);
      if (still.error || still.data?.length) continue;
      await removeForCalendar(
        a,
        open.filter((t) => t.project_id === pr.id && t.status !== "done"),
        "the event was cancelled in the calendar",
      );
      check(
        await db
          .from("cc_projects")
          .update({
            status: "cancelled",
            event: { ...pr.event, key: `removed:${key}` },
            updated_by: a.byLabel,
          })
          .eq("id", pr.id),
      );
      await logProject(a, pr.id, "Calendar event cancelled: project and its open tasks cancelled");
      report.cancelled.push(pr.name);
    }
  }
  return report;
}
