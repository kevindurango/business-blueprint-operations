// Command Centre records, as stored in the cc_* tables.

export type TaskStatus = "not_started" | "in_progress" | "blocked" | "done";
export type Priority = "critical" | "high" | "normal" | "low";
export type MilestoneStatus =
  | "not_started"
  | "in_progress"
  | "blocked"
  | "awaiting_approval"
  | "complete"
  | "done"
  | "cancelled";
export type ProjectStatus = "draft" | "active" | "on_hold" | "completed" | "cancelled";
export type Health = "on_track" | "at_risk" | "off_track";

export interface Person {
  id: string;
  name: string;
  role_title: string;
  email: string | null;
  active: boolean;
}

export interface Project {
  id: string;
  name: string;
  goal: string;
  description: string;
  lead_id: string | null;
  start: string | null;
  target: string | null;
  status: ProjectStatus;
  priority: Priority;
  activation_lead_days: number | null;
  restricted: boolean;
  health: Health | null;
  health_reviewed: boolean;
  health_at: string | null;
  health_by: string | null;
  source: string;
  workflow: string | null;
  event: { key: string; title: string; start: string; end: string | null; source?: string } | null;
  created_at: string;
  updated_at: string;
}

export interface Milestone {
  id: string;
  project_id: string;
  name: string;
  description: string;
  deliverable: string;
  owner_id: string | null;
  due: string | null;
  planned_start: string | null;
  work_start: string | null;
  active_from: string | null;
  status: MilestoneStatus;
  sort: number;
  restricted: boolean;
  source: string;
  created_by_person: string | null;
  created_at: string;
}

export interface FollowUp {
  kind: "decision" | "action";
  personId: string;
}

export interface Task {
  id: string;
  /** Set on tasks created by a repeating task (and the date it's for). */
  recurring_id?: string | null;
  recurring_on?: string | null;
  /** Set on tasks created from a meeting transcript. */
  meeting_id?: string | null;
  title: string;
  description: string;
  person_id: string | null;
  project_id: string | null;
  milestone_id: string | null;
  due: string | null;
  active_from: string | null;
  status: TaskStatus;
  status_at: string | null;
  priority: Priority;
  blocked_reason: string;
  completed_at: string | null;
  completed_by: string;
  restricted: boolean;
  via_project: boolean;
  follow_up: FollowUp | null;
  removed: boolean;
  removed_at: string | null;
  removed_by: string;
  source: string;
  created_by: string | null;
  original_due: string | null;
  revised_due: string | null;
  revised_by: string | null;
  needs_confirmation: boolean;
  owner_role: string | null;
  rule: string | null;
  /** How a workflow task's due date was worked out (recalculated when its event moves). */
  due_rule: { k: string; d?: number; session?: string | null } | null;
  source_label: string | null;
  source_flag: string | null;
  /** Steps: the main task this is a step of, and its place in the order. */
  parent_id: string | null;
  step_order: number | null;
  /** Evidence needed before it can be marked done (null = none). */
  evidence: EvidenceKind | null;
  /** When a step became workable (its prerequisites were done), and when work first started. */
  activated_at: string | null;
  started_at: string | null;
  created_at: string;
  updated_at: string;
  updated_by: string;
}

export type EvidenceKind = "link" | "note" | "any";
export const EVIDENCE_LABEL: Record<EvidenceKind, string> = {
  link: "a link or a file",
  note: "a note",
  any: "a link, file or note",
};

/** A step waits for another step to be done. */
export interface TaskDep {
  task_id: string;
  depends_on: string;
}

/** Another team's step that one of our tasks waits for: a name and a status, never a task. */
export interface Gate {
  id: string;
  project_id: string;
  name: string;
  source: string;
  status: "pending" | "confirmed";
  confirmed_at: string | null;
  confirmed_by: string;
}
export interface TaskGate {
  task_id: string;
  gate_id: string;
}

export interface Evidence {
  id: string;
  task_id: string;
  url: string | null;
  note: string | null;
  /** A file in the private cc-task-files bucket (opened through a short-lived signed link). */
  file_path?: string | null;
  file_name?: string | null;
  file_size?: number | null;
  file_type?: string | null;
  by_label: string;
  by_user?: string | null;
  at: string;
}

export interface Note {
  id: string;
  task_id: string | null;
  project_id: string | null;
  text: string;
  internal: boolean;
  by_label: string;
  on_behalf_of: string | null;
  at: string;
}

export interface Activity {
  id: string;
  task_id: string | null;
  project_id: string | null;
  text: string;
  by_label: string;
  as_admin: boolean;
  internal: boolean;
  on_behalf_of: string | null;
  at: string;
}

export interface Focus {
  person_id: string;
  date: string;
  ids: string[] | null;
  at: string;
  by_label: string;
  on_behalf_of: string | null;
}

export interface CcData {
  isAdmin: boolean;
  myPersonId: string | null;
  people: Person[];
  projects: Project[];
  milestones: Milestone[];
  tasks: Task[]; // not removed
  removed: Task[];
  notes: Note[];
  activity: Activity[];
  focus: Focus[];
  /** Empty until the steps migration has run. */
  deps: TaskDep[];
  evidence: Evidence[];
  /** Empty until the gates migration has run. */
  gates: Gate[];
  taskGates: TaskGate[];
}

export const STATUS_LABEL: Record<TaskStatus, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  blocked: "Blocked",
  done: "Done",
};
export const STATUSES: TaskStatus[] = ["not_started", "in_progress", "blocked", "done"];
export const PRIORITY_LABEL: Record<Priority, string> = {
  critical: "Critical",
  high: "High",
  normal: "Normal",
  low: "Low",
};
export const PRIORITIES: Priority[] = ["critical", "high", "normal", "low"];
export const MS_LABEL: Record<MilestoneStatus, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  blocked: "Blocked",
  awaiting_approval: "Awaiting approval",
  complete: "Done",
  done: "Done",
  cancelled: "Cancelled",
};
export const PROJECT_STATUS_LABEL: Record<ProjectStatus, string> = {
  draft: "Draft",
  active: "Active",
  on_hold: "On hold",
  completed: "Completed",
  cancelled: "Cancelled",
};
export const HEALTH_LABEL: Record<Health, string> = {
  on_track: "On track",
  at_risk: "At risk",
  off_track: "Off track",
};
