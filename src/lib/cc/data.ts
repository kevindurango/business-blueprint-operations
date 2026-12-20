// Loading and saving Command Centre data. Admins write the cc_* tables directly (row-level security
// allows it); team members' changes go through the checked cc_* database functions.
import type { SupabaseClient } from "@supabase/supabase-js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetch-all";
import { setOfficeClosures } from "./schedule";
import type {
  Activity,
  CcData,
  Evidence,
  EvidenceKind,
  Focus,
  Gate,
  Milestone,
  Note,
  Person,
  Project,
  Task,
  TaskDep,
  TaskGate,
} from "./types";

// The generated database types don't include the Command Centre tables yet.
const db = supabase as unknown as SupabaseClient;

export const CC_QUERY_KEY = ["command-centre"] as const;

/** Every row of a table (read in pages: the database returns at most 1,000 rows per request). `order`: a column
 *  that gives a stable order (its id), when the table has one. */
async function rows<T>(table: string, order: string | null = "id"): Promise<T[]> {
  const { data, error } = await fetchAll<T>(
    (from, to) => {
      const q = db.from(table).select("*");
      return (order ? q.order(order) : q).range(from, to);
    },
    1000,
    4,
    `cc:${table}`,
  );
  if (error) throw new Error(error.message);
  return data;
}
/** For tables added by a later migration: empty until it has run. */
async function optionalRows<T>(table: string, order: string | null = "id"): Promise<T[]> {
  try {
    return await rows<T>(table, order);
  } catch {
    return [];
  }
}

export interface CcLoad extends CcData {
  byLabel: string;
}

/** Who's signed in, plus the once-in-a-while jobs (topping up repeating tasks, reading office closures). Done on
 *  the first load and then at most every 10 minutes, not on every reload after a save: a reload after a save is
 *  just one round of reads. */
let setup: {
  at: number;
  user: string;
  isAdmin: boolean;
  myPersonId: string | null;
  byLabel: string;
} | null = null;
const SETUP_EVERY = 10 * 60_000;

async function loadSetup(user: string) {
  const [admin, me, label] = await Promise.all([
    db.rpc("cc_is_admin"),
    db.rpc("cc_my_person"),
    db.rpc("cc_by_label"),
  ]);
  if (admin.error) throw new Error(admin.error.message);
  const isAdmin = Boolean(admin.data);
  const myPersonId = (me.data as string | null) ?? null;
  if (isAdmin || myPersonId) {
    // Top up repeating tasks before reading tasks (does nothing until the repeating-tasks migration has run), and
    // read the office closures ("Office closed" on the calendar: no task starts while the office is closed).
    const [, closed] = await Promise.all([
      db.rpc("cc_generate_recurring"),
      db.from("custom_events").select("title,date,end_date").eq("category", "teamaway"),
    ]);
    setOfficeClosures(
      ((closed.data ?? []) as { title: string; date: string; end_date: string | null }[]).map(
        (c) => ({ title: c.title, start: c.date, end: c.end_date ?? c.date }),
      ),
    );
  }
  setup = {
    at: Date.now(),
    user,
    isAdmin,
    myPersonId,
    byLabel: (label.data as string) || (isAdmin ? "Admin" : "Team member"),
  };
  return setup;
}

async function loadAll(): Promise<CcLoad | null> {
  // The signed-in user (read locally, no request): a different user redoes the setup.
  const user = (await supabase.auth.getSession()).data.session?.user.id ?? "";
  const s =
    setup && setup.user === user && Date.now() - setup.at < SETUP_EVERY
      ? setup
      : await loadSetup(user);
  const { isAdmin, myPersonId } = s;
  if (!isAdmin && !myPersonId) return null; // signed in, but not on the team list
  const [people, projects, milestones, tasks, notes, focus, deps, evidence, gates, taskGates] =
    await Promise.all([
      rows<Person>("cc_people"),
      rows<Project>("cc_projects"),
      rows<Milestone>("cc_milestones"),
      rows<Task>("cc_tasks"),
      rows<Note>("cc_notes"),
      rows<Focus>("cc_focus", null),
      optionalRows<TaskDep>("cc_task_deps", null),
      optionalRows<Evidence>("cc_task_evidence"),
      optionalRows<Gate>("cc_gates"),
      optionalRows<TaskGate>("cc_task_gates", null),
    ]);
  const removedIds = new Set(tasks.filter((t) => t.removed).map((t) => t.id));
  return {
    isAdmin,
    myPersonId,
    byLabel: s.byLabel,
    people,
    projects,
    milestones,
    // Steps of a removed task are gone with it (they don't count on milestones, lists or workloads).
    tasks: tasks.filter((t) => !t.removed && !(t.parent_id && removedIds.has(t.parent_id))),
    removed: tasks
      .filter((t) => t.removed)
      .sort((a, b) => (b.removed_at ?? "").localeCompare(a.removed_at ?? "")),
    notes,
    focus,
    deps,
    evidence,
    gates,
    taskGates,
  };
}

export function useCcData(enabled: boolean) {
  return useQuery({
    queryKey: CC_QUERY_KEY,
    queryFn: loadAll,
    enabled,
    // Fresh for 90 seconds: switching back to the tab doesn't reload everything each time.
    staleTime: 90_000,
    refetchOnWindowFocus: true,
  });
}

/** A task's or project's history, read when it's opened (the full history isn't loaded up front: it only grows). */
export function useHistory(kind: "task" | "project", id: string) {
  return useQuery({
    queryKey: [...CC_QUERY_KEY, "history", kind, id],
    staleTime: 30_000,
    queryFn: async () => {
      const r = await db
        .from("cc_activity")
        .select("id,task_id,project_id,text,by_label,as_admin,internal,on_behalf_of,at")
        .eq(kind === "task" ? "task_id" : "project_id", id)
        .order("at", { ascending: false })
        .limit(500);
      if (r.error) throw new Error(r.error.message);
      return (r.data ?? []) as Activity[];
    },
  });
}

export function useRefresh() {
  const qc = useQueryClient();
  return useCallback(() => qc.invalidateQueries({ queryKey: CC_QUERY_KEY }), [qc]);
}

/** Changes the loaded Command Centre data on screen at once, before the database answers (an "optimistic"
 *  update). The reload after the save replaces it with the real data. */
export type CcPatch = (d: CcLoad) => CcLoad;

/** A patch that changes some fields of some tasks. */
export const patchTasks =
  (ids: string | string[], change: Partial<Task> | ((t: Task) => Partial<Task>)): CcPatch =>
  (d) => {
    const set = new Set(Array.isArray(ids) ? ids : [ids]);
    return {
      ...d,
      tasks: d.tasks.map((t) =>
        set.has(t.id) ? { ...t, ...(typeof change === "function" ? change(t) : change) } : t,
      ),
    };
  };

/** A patch that takes tasks off the lists (removed). */
export const dropTasks =
  (ids: string | string[]): CcPatch =>
  (d) => {
    const set = new Set(Array.isArray(ids) ? ids : [ids]);
    return {
      ...d,
      tasks: d.tasks.filter((t) => !set.has(t.id) && !(t.parent_id && set.has(t.parent_id))),
    };
  };

function check(res: { error: { message: string } | null }) {
  if (res.error) throw new Error(res.error.message);
}

export interface Actor {
  byLabel: string;
  isAdmin: boolean;
  /** Set when an admin acts inside someone else's worklist preview. */
  onBehalfOf: string | null;
}

export const who = (a: Actor, onBehalfName?: string) =>
  a.byLabel + (a.onBehalfOf && onBehalfName ? ` for ${onBehalfName}` : "");

export async function logTask(a: Actor, taskId: string, text: string) {
  check(
    await db.from("cc_activity").insert({
      task_id: taskId,
      text: text.slice(0, 600),
      by_label: a.byLabel,
      as_admin: a.isAdmin,
      on_behalf_of: a.onBehalfOf,
    }),
  );
}
export async function logProject(a: Actor, projectId: string, text: string) {
  check(
    await db.from("cc_activity").insert({
      project_id: projectId,
      text: text.slice(0, 600),
      by_label: a.byLabel,
      as_admin: a.isAdmin,
    }),
  );
}

// ----- Tasks -----

export async function setStatus(taskId: string, status: string, reason = "") {
  check(await db.rpc("cc_set_task_status", { p_task: taskId, p_status: status, p_reason: reason }));
}

export async function addNote(a: Actor, taskId: string, text: string, internal: boolean) {
  if (internal) {
    if (!a.isAdmin) throw new Error("Only admins can add internal notes.");
    check(
      await db.from("cc_notes").insert({
        task_id: taskId,
        text,
        internal: true,
        by_label: a.byLabel,
        on_behalf_of: a.onBehalfOf,
      }),
    );
    return;
  }
  check(await db.rpc("cc_add_task_note", { p_task: taskId, p_text: text }));
}

/** Admin edit of a task's fields, with one history line. */
export async function updateTask(
  a: Actor,
  taskId: string,
  patch: Partial<Task>,
  logText?: string,
  byName?: string,
) {
  check(
    await db
      .from("cc_tasks")
      .update({ ...patch, updated_by: who(a, byName) })
      .eq("id", taskId),
  );
  if (logText) await logTask(a, taskId, logText);
}

export async function createTask(a: Actor, fields: Partial<Task>, logText: string) {
  const { data, error } = await db
    .from("cc_tasks")
    .insert({
      status: "not_started",
      priority: "normal",
      source: "admin",
      ...fields,
      updated_by: a.byLabel,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  await logTask(a, data.id as string, logText);
  return data.id as string;
}

/** Removes a task (and its steps); returns the removal time stamp, which restoreTask uses to bring back the same steps. */
export async function removeTask(a: Actor, t: Task): Promise<string | null> {
  if (!a.isAdmin) {
    check(await db.rpc("cc_remove_my_task", { p_task: t.id }));
    return null;
  }
  const at = new Date().toISOString();
  await updateTask(
    a,
    t.id,
    { removed: true, removed_at: at, removed_by: a.byLabel },
    "Removed this task",
  );
  // Its steps go with it (same time stamp, so restoring the task brings back exactly these).
  check(
    await db
      .from("cc_tasks")
      .update({ removed: true, removed_at: at, removed_by: a.byLabel })
      .eq("parent_id", t.id)
      .eq("removed", false),
  );
  return at;
}

export async function restoreTask(a: Actor, t: Task) {
  await updateTask(
    a,
    t.id,
    { removed: false, removed_at: null, removed_by: "" },
    "Restored this task",
  );
  if (t.removed_at)
    check(
      await db
        .from("cc_tasks")
        .update({ removed: false, removed_at: null, removed_by: "" })
        .eq("parent_id", t.id)
        .eq("removed_at", t.removed_at),
    );
}

export async function editTaskText(a: Actor, t: Task, title: string, description: string) {
  if (!a.isAdmin)
    return check(
      await db.rpc("cc_edit_my_task", { p_task: t.id, p_title: title, p_description: description }),
    );
  await updateTask(a, t.id, { title, description }, "Edited the title or description");
}

export async function addMyTask(fields: {
  title: string;
  description: string;
  due: string | null;
  priority: string;
  projectId: string;
  milestoneId: string;
}) {
  check(
    await db.rpc("cc_add_my_task", {
      p_title: fields.title,
      p_description: fields.description,
      p_due: fields.due || null,
      p_priority: fields.priority,
      p_project: fields.projectId,
      p_milestone: fields.milestoneId,
    }),
  );
}

export async function setFocus(personId: string, date: string, ids: string[] | null) {
  check(await db.rpc("cc_set_focus", { p_person: personId, p_date: date, p_ids: ids }));
}

// ----- Projects, milestones, people (admin only) -----

export async function saveProject(
  a: Actor,
  id: string | null,
  fields: Partial<Project>,
  logText: string,
) {
  if (id) {
    check(
      await db
        .from("cc_projects")
        .update({ ...fields, updated_by: a.byLabel })
        .eq("id", id),
    );
    if (logText) await logProject(a, id, logText);
    return id;
  }
  const { data, error } = await db
    .from("cc_projects")
    .insert({ source: "admin", ...fields, updated_by: a.byLabel })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  await logProject(a, data.id as string, logText);
  return data.id as string;
}

/** Restricting a project also restricts its milestones and the tasks that are only restricted through it. */
export async function setProjectRestricted(a: Actor, projectId: string, restricted: boolean) {
  check(
    await db.from("cc_projects").update({ restricted, updated_by: a.byLabel }).eq("id", projectId),
  );
  check(await db.from("cc_milestones").update({ restricted }).eq("project_id", projectId));
  if (restricted)
    check(
      await db
        .from("cc_tasks")
        .update({ restricted: true, via_project: true })
        .eq("project_id", projectId)
        .eq("restricted", false),
    );
  else
    check(
      await db
        .from("cc_tasks")
        .update({ restricted: false, via_project: false })
        .eq("project_id", projectId)
        .eq("via_project", true),
    );
  await logProject(
    a,
    projectId,
    restricted ? "Made restricted (management only)" : "Made visible to the team",
  );
}

export async function setHealth(a: Actor, projectId: string, health: string, label: string) {
  check(
    await db
      .from("cc_projects")
      .update({
        health,
        health_reviewed: true,
        health_at: new Date().toISOString(),
        health_by: a.byLabel,
      })
      .eq("id", projectId),
  );
  await logProject(a, projectId, `Status set to ${label}`);
}

export async function addProjectNote(a: Actor, projectId: string, text: string) {
  check(
    await db
      .from("cc_notes")
      .insert({ project_id: projectId, text, internal: true, by_label: a.byLabel }),
  );
}

export async function saveMilestone(
  a: Actor,
  id: string | null,
  projectId: string,
  fields: Partial<Milestone>,
  projectRestricted: boolean,
  sort: number,
) {
  if (id) {
    check(
      await db
        .from("cc_milestones")
        .update({ ...fields, updated_by: a.byLabel })
        .eq("id", id),
    );
    await logProject(a, projectId, `Edited milestone: ${fields.name}`);
  } else {
    check(
      await db.from("cc_milestones").insert({
        ...fields,
        project_id: projectId,
        source: "admin",
        restricted: projectRestricted,
        sort,
        updated_by: a.byLabel,
      }),
    );
    await logProject(a, projectId, `Added milestone: ${fields.name}`);
  }
}

export async function savePerson(id: string | null, fields: Partial<Person>) {
  const clean = { ...fields, email: fields.email ? fields.email.trim().toLowerCase() : null };
  const res = id
    ? await db.from("cc_people").update(clean).eq("id", id)
    : await db.from("cc_people").insert(clean);
  if (res.error?.code === "23505")
    throw new Error("Someone else on the team list already has that email.");
  check(res);
}

// ----- Steps (a main task broken into sequential steps) -----

export interface StepFields {
  title: string;
  description: string;
  person_id: string | null;
  due: string | null;
  evidence: EvidenceKind | null;
  /** The steps it waits for. */
  after: string[];
}

export async function addStep(parentId: string, f: StepFields) {
  check(
    await db.rpc("cc_add_step", {
      p_parent: parentId,
      p_title: f.title,
      p_description: f.description,
      p_person: f.person_id,
      p_due: f.due || null,
      p_evidence: f.evidence ?? "",
      p_after: f.after,
    }),
  );
}

/** Set which steps a step waits for (activation and locks follow automatically). */
export async function setStepDeps(
  a: Actor,
  step: Task,
  after: string[],
  current: string[],
  names: Map<string, string>,
) {
  const add = after.filter((x) => !current.includes(x));
  const drop = current.filter((x) => !after.includes(x));
  if (!add.length && !drop.length) return;
  // Add before removing, so the step never briefly has no prerequisites (which would activate it).
  if (add.length)
    check(
      await db.from("cc_task_deps").insert(add.map((d) => ({ task_id: step.id, depends_on: d }))),
    );
  if (drop.length)
    check(await db.from("cc_task_deps").delete().eq("task_id", step.id).in("depends_on", drop));
  await logTask(
    a,
    step.id,
    after.length
      ? `Now waits for: ${after.map((x) => `"${names.get(x) ?? "a step"}"`).join(", ")}`
      : "No longer waits for another step",
  );
}

/** Move a step up or down. Steps that simply followed the step before them keep doing so in the new order. */
export async function moveStep(a: Actor, steps: Task[], deps: TaskDep[], step: Task, dir: -1 | 1) {
  const i = steps.findIndex((s) => s.id === step.id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= steps.length) return;
  const before = steps.map((s) => s.id);
  const after = [...before];
  [after[i], after[j]] = [after[j], after[i]];
  const depsOf = (id: string) => deps.filter((d) => d.task_id === id).map((d) => d.depends_on);
  const names = new Map(steps.map((s) => [s.id, s.title]));
  for (let k = 0; k < after.length; k++)
    check(
      await db
        .from("cc_tasks")
        .update({ step_order: k + 1 })
        .eq("id", after[k]),
    );
  // Relink only steps whose prerequisites were exactly "the step before" (or none, for the first step).
  for (const id of before) {
    const cur = depsOf(id);
    const oldIdx = before.indexOf(id);
    const wasLinear =
      oldIdx === 0 ? cur.length === 0 : cur.length === 1 && cur[0] === before[oldIdx - 1];
    if (!wasLinear) continue;
    const newIdx = after.indexOf(id);
    const want = newIdx === 0 ? [] : [after[newIdx - 1]];
    if (want.join() !== cur.join())
      await setStepDeps(
        a,
        steps.find((s) => s.id === id)!,
        want,
        cur,
        names,
      );
  }
  await logTask(a, step.id, `Moved to step ${j + 1}`);
}

/** Remove a step (kept in Removed tasks with its history). Steps that waited for it wait for its prerequisites. */
export async function removeStep(a: Actor, step: Task, deps: TaskDep[]) {
  const mine = deps.filter((d) => d.task_id === step.id).map((d) => d.depends_on);
  const dependents = deps.filter((d) => d.depends_on === step.id).map((d) => d.task_id);
  for (const id of dependents) {
    const rows = mine
      .filter((x) => !deps.some((d) => d.task_id === id && d.depends_on === x))
      .map((x) => ({ task_id: id, depends_on: x }));
    if (rows.length) check(await db.from("cc_task_deps").insert(rows));
  }
  await removeTask(a, step);
}

// ----- Work references: a link, note and/or file on a task -----

const FILES = "cc-task-files";
export const MAX_FILE_MB = 25;

/** Add a reference. A file is uploaded first (under the task's folder), then recorded. */
export async function addWorkRef(
  taskId: string,
  f: { url: string; note: string; file?: File | null },
) {
  let path: string | null = null;
  const file = f.file ?? null;
  if (file) {
    if (file.size > MAX_FILE_MB * 1024 * 1024)
      throw new Error(`That file is over ${MAX_FILE_MB} MB. Share a link to it instead.`);
    const safe = file.name.replace(/[^\w.\- ]+/g, "_").slice(-120) || "file";
    path = `${taskId}/${crypto.randomUUID()}-${safe}`;
    const up = await db.storage
      .from(FILES)
      .upload(path, file, { contentType: file.type || undefined, upsert: false });
    if (up.error) throw new Error(`Couldn't upload the file: ${up.error.message}`);
  }
  const res = await db.rpc("cc_add_task_ref", {
    p_task: taskId,
    p_url: f.url,
    p_note: f.note,
    p_file_path: path,
    p_file_name: file?.name ?? null,
    p_file_size: file?.size ?? null,
    p_file_type: file?.type || null,
  });
  if (res.error && path) await db.storage.from(FILES).remove([path]);
  check(res);
}

/** Remove a reference (and its file). */
export async function removeWorkRef(id: string) {
  const res = await db.rpc("cc_remove_task_ref", { p_id: id });
  check(res);
  const path = res.data as string | null;
  if (path) await db.storage.from(FILES).remove([path]);
}

/** Open a reference's file through a signed link that works for 5 minutes. */
export async function openWorkFile(path: string) {
  // Open the tab first (in the click) so pop-up blockers allow it, then point it at the file.
  const tab = window.open("", "_blank");
  const { data, error } = await db.storage.from(FILES).createSignedUrl(path, 300);
  if (error || !data) {
    tab?.close();
    throw new Error("Couldn't open the file. You may not have access to it.");
  }
  if (tab) tab.location.href = data.signedUrl;
  else window.location.href = data.signedUrl;
}

/** Confirm a gate (the other team says it's done), or put it back to pending. Admins or the project lead. */
export async function setGate(gateId: string, confirmed: boolean) {
  check(await db.rpc("cc_set_gate", { p_gate: gateId, p_confirmed: confirmed }));
}

/** The on-screen change for a status change (the database sets the same fields). */
export const statusPatch = (
  ids: string | string[],
  status: Task["status"],
  reason = "",
): CcPatch => {
  const now = new Date().toISOString();
  return patchTasks(ids, (t) => ({
    status,
    status_at: now,
    blocked_reason: status === "blocked" ? reason : "",
    completed_at: status === "done" ? now : null,
    started_at: t.started_at ?? (status === "in_progress" ? now : null),
  }));
};
