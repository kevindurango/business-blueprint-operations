// Approving reviewed workflows into projects, and applying calendar event changes.
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { Actor } from "./data";
import { fmtDate, today } from "./dates";
import {
  includedKeys,
  leaveMove,
  srcLabel,
  type CalEvent,
  type EventChange,
  type EventRef,
  type EventSettings,
  type Proposal,
  type Workflow,
} from "./events";
import { leaveText, type LeaveByPerson } from "./schedule";
import type { Task } from "./types";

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
  const keep = includedKeys(
    p.stages.flatMap((s) => s.tasks),
    draft.excluded,
  );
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
  const taskLinks = made.flatMap((t) =>
    t.after
      .filter((k) => madeKeys.has(k))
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
  // Record the approval and the choices made, so the event shows as done and isn't offered again.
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
      })
      .eq("id", ch.project.id),
  );
  await logProject(
    a,
    ch.project.id,
    `Calendar event moved from ${fmtDate(ch.from.start)}${ch.from.end ? `–${fmtDate(ch.from.end)}` : ""} to ${fmtDate(ev.start)}${ev.end ? `–${fmtDate(ev.end)}` : ""}: ${ch.recalc.length} task date(s) recalculated, ${ch.flagged.length} left as they were`,
  );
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
