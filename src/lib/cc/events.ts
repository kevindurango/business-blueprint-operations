// Events & workflows: calendar events, event types, and turning an event into a project
// (Command Centre rebuild spec, section 6).
import { isOnHold } from "@/lib/calendar-views";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetch-all";
import { categoryById, events as builtInEvents, groupOf } from "@/lib/events";
import { addDays, fmtDate, toWeekday, today } from "./dates";
import {
  avoidClosure,
  avoidLeave,
  officeClosureOn,
  setOfficeClosures,
  type Closure,
  type LeaveByPerson,
  type LeaveMove,
  type LeaveRow,
} from "./schedule";
import type { Project, Task } from "./types";

const db = supabase as unknown as SupabaseClient;

// ----- Event reference (imported from the Command Centre: mgmt/eventref) -----

export interface WhenRule {
  /** "tbc": no rule; an admin sets the date (steps then just unlock in order). */
  k: "before" | "day" | "after" | "first" | "month1" | "prev26" | "q4prev" | "tbc";
  d?: number;
}
export interface WfStep {
  id: string;
  t: string;
  txt: string;
  c?: string;
  src?: string;
  owner?: string;
  desc?: string;
  flag?: string;
  gate?: string;
  when: WhenRule;
  /** Our own steps that must be done first (step ids in this workflow). */
  after?: string[];
  /** Gates (another team's steps) that must be confirmed first. */
  needs?: string[];
  /** This step is a subtask of that main step (a step id in this workflow). The main step becomes a task with
   *  steps: it's done when all its subtasks are done. */
  parent?: string;
  /** Only for events in these months (1–12), e.g. [11] for a step that's only for the November event. */
  months?: number[];
}
/** A prerequisite done by another team: only a name and pending/confirmed, never a task. */
export interface WfGate {
  id: string;
  name: string;
  src?: string;
}
export interface WfStage {
  name: string;
  scope?: "month" | "session";
  steps: WfStep[];
}
export interface Workflow {
  label: string;
  type: string;
  /** Bumped on every save in the workflow editor (used to spot someone else's change). */
  rev?: number;
  /** Approved for automatic tasks (small and medium events): counts while auto.rev equals rev, so saving a change
   *  to the workflow means approving it again. */
  auto?: { rev: number; at: string; by: string };
  monthly?: boolean;
  /** "tour": events of this type a few days apart form one project (e.g. a multi-city sales tour). */
  group?: "tour";
  gates?: WfGate[];
  notes?: string[];
  stages: WfStage[];
  yearly?: { t: string; when: string; src: string }[];
  sheetOnly?: { t: string; when: string; src: string }[];
}
export interface EType {
  id: string;
  label: string;
  tier: string | null;
  wf: string | null;
  info?: string;
}
export interface Tier {
  label: string;
  leadDays: number | null;
  leadText: string;
  rule?: string;
  src?: string;
}
export interface RefEvent {
  key: string;
  title: string;
  type: string;
  start: string;
  end?: string;
  src: string;
}
export interface EventRef {
  SRC: Record<string, string>;
  TIERS: Record<string, Tier>;
  ETYPES: EType[];
  COMPS: Record<string, string>;
  WF: Record<string, Workflow>;
  CAL_EVENTS: RefEvent[];
}
export interface EventSettings {
  /** Admin overrides: tier per event type, and event type per calendar event. */
  tiers: Record<string, string>;
  eventTypes: Record<string, string>;
  /** Event types marked "No workflow needed": never reviewed, no tasks. */
  noWorkflow?: string[];
}

/** Whether an event type is marked "No workflow needed". */
export const noWorkflowNeeded = (settings: EventSettings, typeId: string | null | undefined) =>
  !!typeId && (settings.noWorkflow ?? []).includes(typeId);
export interface Draft {
  key: string;
  status: "draft" | "approved";
  event_key: string;
  workflow: string;
  owners: Record<string, string>;
  excluded: Record<string, boolean>;
  lead_days: number;
  project_id: string | null;
  created_at: string;
  created_by: string;
  approved_at: string | null;
}

/** Replace source codes ("SHEET R26") with readable names ("Sheet1 R26"). */
export function srcLabel(ref: EventRef, s: string | undefined) {
  if (!s) return "";
  return s
    .replace(/\b(SHEET|TEST|LEAD|FLOW|WWF|CAL|LOV)\b/g, (code) => {
      const full = ref.SRC[code];
      if (!full) return code;
      const parts = full.split(" · ");
      return parts[parts.length - 1];
    })
    .replace("BB Events Management Sheet", "Events sheet");
}

// ----- Calendar events -----

export interface CalEvent {
  key: string;
  title: string;
  start: string;
  end: string | null;
  category: string;
  dayCategories: string[] | null;
  location: string;
  source: "Calendar";
  /** Session details from the calendar (shown at the top of the event's project). */
  time?: string;
  description?: string;
  speaker?: string;
}

/** Calendar event types the Command Centre leaves out of Events altogether (still on the calendar). */
const NOT_COMMAND_CENTRE_EVENTS = ["onebrain"]; // 1Brain Launch

/** Calendar category → event type in the Command Centre's reference. */
const CATEGORY_TYPE: Record<string, string> = {
  deepdive: "dd",
  workshop: "ww",
  marketingmonday: "mm",
  funwithai: "fwai",
  dale: "dale",
  ai: "aim",
  fasttrack: "ft",
  nzfasttrack: "ft",
  ateam: "ateam",
  nzateam: "ateam",
  conference: "intl",
  igrow: "igrow",
  tour: "tour",
  masters: "masters",
  wealth: "wbs",
  roundtable: "rtd",
  onlineroundtable: "ortd",
  workweek: "workweek",
  charity: "bike",
  adventureclub: "adventure",
  mastersbalesin: "balesin",
  nzevents: "nzaus",
  ausevents: "nzaus",
};

/** The event type for a calendar event: an admin override, else matched from its category.
 *  In-person conferences are multi-day events made of Masterclass / Business Blueprint / Round Table days. */
export function typeOfEvent(ev: CalEvent, settings: EventSettings): string | null {
  if (isOnHold(ev.category)) return null; // e.g. Marketing Monday while it's on hold
  if (settings.eventTypes[ev.key]) return settings.eventTypes[ev.key];
  // Balesin trips (Fast Track, Elite, Masters) share the Balesin workflow, whatever calendar colour they use.
  if (/\bbalesin\b/i.test(ev.title)) return "balesin";
  // In-person NZ sales events are tour days; the online ones aren't.
  if (ev.category === "nzevents" && !/\bonline\b/i.test(`${ev.location} ${ev.title}`))
    return "nztour";
  // In-person AUS sales events are AUS tour days (the AUS Sales Tour workflow); online ones aren't.
  if (ev.category === "ausevents" && !/\bonline\b/i.test(`${ev.location} ${ev.title}`))
    return "austour";
  const days = ev.dayCategories ?? [];
  if (
    ev.end &&
    ev.end !== ev.start &&
    (days.includes("masterclass") ||
      days.includes("blueprint") ||
      ev.category === "masterclass" ||
      ev.category === "blueprint")
  )
    return "conf";
  return CATEGORY_TYPE[ev.category] ?? null;
}

interface CustomRow {
  id: string;
  title: string;
  date: string;
  end_date: string | null;
  category: string;
  day_categories: string[] | null;
  location: string | null;
  team_kind: string | null;
  time: string | null;
  description: string | null;
  speaker: string | null;
}

/** Live programme events from the calendar (built-in and added in the app), without removed events,
 *  leave, travel, birthdays or public holidays. */
async function loadCalendarEvents(): Promise<CalEvent[]> {
  const [custom, removed] = await Promise.all([
    fetchAll((from, to) =>
      db
        .from("custom_events")
        .select(
          "id,title,date,end_date,category,day_categories,location,team_kind,time,description,speaker",
        )
        .is("team_kind", null)
        .order("id")
        .range(from, to),
    ),
    db.rpc("get_removed_event_keys"),
  ]);
  if (custom.error) throw new Error(custom.error.message);
  const gone = new Set<string>((removed.data as string[] | null) ?? []);
  const isWork = (category: string) => {
    const c = categoryById[category];
    return (!c || groupOf(c) !== "travel") && !NOT_COMMAND_CENTRE_EVENTS.includes(category);
  };
  const fromCode: CalEvent[] = builtInEvents
    .filter((e) => !gone.has(e.id) && !e.teamKind && isWork(e.category))
    .map((e) => ({
      key: e.id,
      title: e.title,
      start: e.date,
      end: e.endDate ?? null,
      category: e.category,
      dayCategories: e.dayCategories ?? null,
      location: e.location ?? "",
      source: "Calendar",
      time: e.time,
      description: e.description,
      speaker: e.speaker,
    }));
  const fromDb: CalEvent[] = ((custom.data ?? []) as CustomRow[])
    .filter((r) => !gone.has(r.id) && isWork(r.category))
    .map((r) => ({
      key: r.id,
      title: r.title,
      start: r.date,
      end: r.end_date,
      category: r.category,
      dayCategories: r.day_categories,
      location: r.location ?? "",
      source: "Calendar",
      time: r.time ?? "",
      description: r.description ?? "",
      speaker: r.speaker ?? "",
    }));
  // Masterclass and Business Blueprint days are part of the in-person Conference (the Masterclass Day is for
  // Platinum members only), not events of their own: only the multi-day Conference counts.
  const partOfConference = (e: CalEvent) =>
    (e.category === "masterclass" || e.category === "blueprint") && (!e.end || e.end === e.start);
  const events = [...fromCode, ...fromDb].filter((e) => !partOfConference(e));
  return [...events, ...roundTableDays(events)].sort(
    (a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title),
  );
}

/** The Round Table Day is a day of the in-person Conference (its Round Table day, the Thursday), with its own
 *  workflow: each conference gets one, keyed "<conference key>-rtd", so it moves when the conference moves.
 *  Not added when the calendar already has a Round Table Day event on that date. */
export function roundTableDays(events: CalEvent[]): CalEvent[] {
  const own = new Set(events.filter((e) => e.category === "roundtable").map((e) => e.start));
  return events.flatMap((e) => {
    const i = (e.dayCategories ?? []).indexOf("roundtable");
    if (i < 0 || !e.end || e.end === e.start) return [];
    const day = addDays(e.start, i);
    if (day > e.end || own.has(day)) return [];
    return [
      {
        key: `${e.key}-rtd`,
        title: "Round Table Day (Platinum Only)",
        start: day,
        end: null,
        category: "roundtable",
        dayCategories: null,
        location: "In-person, The RoundHouse, UNSW",
        source: "Calendar",
        time: "10:00 AM – 4:00 PM (Sydney time)",
        description: `Day ${i + 1} of ${e.title}: Platinum members' Round Table workshop day. 30 to 35 mentors, one table each, five 50-minute sessions.`,
        speaker: "",
      },
    ];
  });
}

export interface Role {
  id: string;
  title: string;
  person_id: string | null;
  backup_person_id: string | null;
  active: boolean;
  sort: number;
}
export interface StepRole {
  workflow: string;
  step_id: string;
  role_id: string;
}

/** Which role does each workflow step, and who is in each role. */
export interface RoleInfo {
  roles: Role[];
  stepRoles: StepRole[];
  /** Active people's ids (an inactive person can't receive work). */
  activePeople: Set<string>;
}

export function roleForStep(info: RoleInfo | undefined, wfId: string, stepId: string): Role | null {
  if (!info) return null;
  const link = info.stepRoles.find((x) => x.workflow === wfId && x.step_id === stepId);
  const role = link ? info.roles.find((r) => r.id === link.role_id) : undefined;
  return role && role.active ? role : null;
}

/** The person a role's work goes to: the person in the role, else the backup. */
export function roleHolder(info: RoleInfo | undefined, role: Role | null): string | null {
  if (!info || !role) return null;
  for (const id of [role.person_id, role.backup_person_id])
    if (id && info.activePeople.has(id)) return id;
  return null;
}

export async function loadEventData() {
  const [calendar, ref, types, drafts, roles, stepRoles, leave, closed] = await Promise.all([
    loadCalendarEvents(),
    db.from("cc_settings").select("value").eq("key", "eventref").maybeSingle(),
    db.from("cc_settings").select("value").eq("key", "eventtypes").maybeSingle(),
    db.from("cc_event_drafts").select("*"),
    db.from("cc_roles").select("*").order("sort").order("title"),
    db.from("cc_step_roles").select("workflow,step_id,role_id"),
    db.rpc("cc_approved_leave"),
    // Office closures ("Office closed" entries on the calendar): no workflow task falls on them.
    db.from("custom_events").select("title,date,end_date").eq("category", "teamaway"),
  ]);
  const closures: Closure[] = (
    (closed.data ?? []) as { title: string; date: string; end_date: string | null }[]
  ).map((c) => ({ title: c.title, start: c.date, end: c.end_date ?? c.date }));
  setOfficeClosures(closures);
  if (ref.error) throw new Error(ref.error.message);
  const t = (types.data?.value ?? {}) as Partial<EventSettings>;
  return {
    calendar,
    ref: (ref.data?.value as EventRef | undefined) ?? null,
    settings: {
      tiers: t.tiers ?? {},
      eventTypes: t.eventTypes ?? {},
      noWorkflow: t.noWorkflow ?? [],
    } as EventSettings,
    drafts: (drafts.data ?? []) as Draft[],
    // Empty until the roles migration has run.
    roles: (roles.data ?? []) as Role[],
    stepRoles: (stepRoles.data ?? []) as StepRole[],
    // Approved leave from the team calendar (empty until the leave migration has run).
    leave: (leave.error ? [] : (leave.data ?? [])) as LeaveRow[],
    closures,
  };
}

export function roleInfo(
  data: Pick<EventData, "roles" | "stepRoles">,
  activePeople: Iterable<string>,
): RoleInfo {
  return { roles: data.roles, stepRoles: data.stepRoles, activePeople: new Set(activePeople) };
}

/** Event workflows (and their approval) start with 2027 events. Earlier events need no workflow; tasks added by
 *  hand for them work as normal. */
export const WORKFLOWS_FROM = "2027-01-01";
export const needsWorkflowDate = (e: { start: string }) => e.start >= WORKFLOWS_FROM;

/** Upcoming calendar events with a workflow that have no project yet (soonest first). */
export function eventsWaiting(data: EventData, roles: RoleInfo, horizonDays = 180): Proposal[] {
  if (!data.ref) return [];
  const now = today();
  const until = addDays(now, horizonDays);
  const seen = new Set(data.drafts.filter((d) => d.status === "approved").map((d) => d.key));
  const out: Proposal[] = [];
  for (const e of data.calendar) {
    if (e.start < now || e.start > until || !needsWorkflowDate(e)) continue;
    const p = proposal(data.ref, data.settings, data.calendar, e, roles);
    if (!p || seen.has(p.key)) continue;
    // Small and medium events whose workflow is approved for automatic tasks don't wait for review.
    const typeId = typeOfEvent(e, data.settings);
    const tier = typeId ? tierOf(data.ref, data.settings, typeId) : null;
    if (autoApproved(p.wf) && tier && AUTO_TIERS.includes(tier)) continue;
    seen.add(p.key);
    out.push(p);
  }
  return out;
}

export const EVENTS_QUERY_KEY = ["command-centre-events"] as const;

export function useEventData(enabled: boolean) {
  return useQuery({
    queryKey: EVENTS_QUERY_KEY,
    queryFn: loadEventData,
    enabled,
    staleTime: 30_000,
  });
}

export type EventData = Awaited<ReturnType<typeof loadEventData>>;

// ----- Proposals: an event + its workflow → stages and dated tasks -----

/** Whether a proposed task is included: the admin's choice, else every task except on-the-day steps on a day
 *  the office is closed (excluded: true = left out; false = ticked back in). */
export const isIncluded = (
  t: { key: string; closedDay?: boolean },
  excluded: Record<string, boolean>,
) => (t.key in excluded ? !excluded[t.key] : !t.closedDay);

/** The keys of the tasks that will be created: included, and (for a subtask) its main task is included too. */
export function includedKeys(
  tasks: { key: string; closedDay?: boolean; parentKey?: string | null }[],
  excluded: Record<string, boolean>,
) {
  const own = new Set(tasks.filter((t) => isIncluded(t, excluded)).map((t) => t.key));
  return new Set(
    tasks.filter((t) => own.has(t.key) && (!t.parentKey || own.has(t.parentKey))).map((t) => t.key),
  );
}

export interface ProposedTask {
  key: string;
  stepId: string;
  title: string;
  comp: string;
  rule: string;
  due: string | null;
  when: WhenRule;
  session: string | null;
  ownerRole: string;
  /** The role that does this step, and who that is today (null when no role or no one in it). */
  roleId: string | null;
  roleTitle: string | null;
  defaultOwner: string | null;
  desc: string;
  src: string;
  flag: string;
  gate: string;
  past: boolean;
  /** Our tasks (proposed task keys) that must be done first, and gates that must be confirmed first. */
  after: string[];
  needs: string[];
  /** The rule's date when it fell on a weekend and was moved back to the Friday. */
  weekendFrom: string | null;
  /** Set when the date moved off an office closure (its name), rather than a weekend. */
  closedFor: string | null;
  /** An on-the-day step whose day the office is closed: left out unless an admin ticks it back in. */
  closedDay: boolean;
  /** For a subtask: its main task's key (same session). */
  parentKey: string | null;
  /** For a main task: how many subtasks it has (0 otherwise). */
  subtasks: number;
}
export interface ProposedStage {
  name: string;
  scope?: string;
  index: number;
  tasks: ProposedTask[];
  workStart: string | null;
  due: string | null;
}
export interface Proposal {
  key: string;
  name: string;
  event: CalEvent;
  sessions: CalEvent[];
  wfId: string;
  wf: Workflow;
  stages: ProposedStage[];
  tier: Tier | null;
  prepStart: string | null;
  earliest: string | null;
  leadConflict: boolean;
}

/** Steps done on the event itself ("on the day", 0 days before/after) stay on the event's date. */
export const isEventDay = (when: WhenRule) =>
  when.k === "day" || ((when.k === "before" || when.k === "after") && !when.d);

/** A step's due date for a session: the rule's date, moved back to the Friday when it falls on a weekend
 *  (work is scheduled Monday to Friday) and to the last working day before an office closure when the office
 *  is closed then. Steps on the event day itself keep the event's date. */
export function dueFor(
  when: WhenRule,
  session: { start: string; end: string | null },
  first: string,
): string | null {
  const d = ruleDate(when, session, first);
  return d && !isEventDay(when) ? avoidClosure(toWeekday(d)) : d;
}

/** Bring a task's deadline forward when its assignee is on approved leave that day. Event-day steps can't
 *  move (the event is that day); they're flagged instead so someone else can be assigned. */
export function leaveMove(
  t: { due: string | null; when: WhenRule },
  personId: string | null,
  leave: LeaveByPerson | undefined,
): LeaveMove | null {
  return isEventDay(t.when) ? null : avoidLeave(t.due, personId, leave);
}

/** The date a rule gives, before the weekday rule. */
function ruleDate(
  when: WhenRule,
  session: { start: string; end: string | null },
  first: string,
): string | null {
  const monthStart = first.slice(0, 8) + "01";
  switch (when.k) {
    case "before":
      return addDays(session.start, -(when.d ?? 0));
    case "day":
      return session.start;
    case "after":
      return addDays(session.end || session.start, when.d ?? 0);
    case "first":
      return addDays(first, -(when.d ?? 0));
    case "month1":
      return monthStart;
    case "prev26": {
      const [y, m] = monthStart.split("-").map(Number);
      const prev = new Date(Date.UTC(y, m - 2, 26));
      return prev.toISOString().slice(0, 10);
    }
    default:
      return null; // q4prev and anything else: date to confirm
  }
}

/** Whether a workflow's current version is approved for automatic tasks. */
/** A single event's project name: "Deep Dive · Wed, 20 Jan 2027" (or "… · Mon, 1 Feb – Thu, 4 Feb 2027"). */
export const eventProjectName = (ev: { title: string; start: string; end?: string | null }) =>
  `${ev.title} · ${fmtDate(ev.start)}${ev.end && ev.end !== ev.start ? ` – ${fmtDate(ev.end)}` : ""} ${ev.start.slice(0, 4)}`;

/** Whether a project name is still the automatic "title · date year" one (not typed in by someone). */
export const isEventProjectName = (name: string) =>
  /^.+ · [A-Z][a-z]{2}, \d{1,2} [A-Z][a-z]{2,3}( – [A-Z][a-z]{2}, \d{1,2} [A-Z][a-z]{2,3})? \d{4}$/.test(
    name,
  );

/** The name a single event's project should have now, or null to leave it (monthly/tour project, or named by hand). */
export function eventProjectRename(
  pr: { id: string; name: string },
  ev: { key: string; title: string; start: string; end?: string | null },
): string | null {
  if (pr.id !== `wf-${ev.key}` || !isEventProjectName(pr.name)) return null;
  const want = eventProjectName(ev);
  return want === pr.name ? null : want;
}

export const autoApproved = (wf: Workflow | undefined) =>
  !!wf?.auto && wf.auto.rev === (wf.rev ?? 0);
/** Tiers whose events may get tasks automatically (big events always wait for review). */
export const AUTO_TIERS = ["small", "medium"];

export const tierOf = (ref: EventRef, settings: EventSettings, typeId: string) => {
  if (settings.tiers[typeId] !== undefined) return settings.tiers[typeId] || null;
  return ref.ETYPES.find((e) => e.id === typeId)?.tier ?? null;
};

/** In a monthly project, "this month's" / "the month" means the project's month, which isn't the month the work is
 *  done in (January's set-up happens in December), so the title names it: "Add January's sessions…". */
export function forMonth(title: string, ym: string) {
  const m = new Date(ym + "-01T00:00:00Z").toLocaleDateString("en-AU", {
    month: "long",
    timeZone: "UTC",
  });
  return title.replace(/\b(this|the) month's\b/gi, `${m}'s`).replace(/\b(this|the) month\b/gi, m);
}

const monthName = (ym: string) =>
  new Date(ym + "-01T00:00:00Z").toLocaleDateString("en-AU", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

export function proposal(
  ref: EventRef,
  settings: EventSettings,
  calendar: CalEvent[],
  ev: CalEvent,
  roles?: RoleInfo,
): Proposal | null {
  const typeId = typeOfEvent(ev, settings);
  const etype = ref.ETYPES.find((e) => e.id === typeId);
  const wfId = etype?.wf;
  const wf = wfId ? ref.WF[wfId] : undefined;
  if (!wf || !wfId || !typeId || noWorkflowNeeded(settings, typeId)) return null;
  const now = today();
  let sessions = [ev];
  let key = ev.key;
  let name = eventProjectName(ev);
  if (wf.monthly) {
    const ym = ev.start.slice(0, 7);
    sessions = calendar
      .filter((e) => typeOfEvent(e, settings) === typeId && e.start.slice(0, 7) === ym)
      .sort((a, b) => a.start.localeCompare(b.start));
    if (!sessions.length) sessions = [ev];
    // Workshop Wednesday keeps its original key; other monthly workflows are keyed by event type,
    // since one workflow can serve several types (Marketing Monday and Fun with AI Friday).
    key = wfId === "ww" ? `ww-month-${ym}` : `${typeId}-month-${ym}`;
    name = `${wfId === "ww" ? wf.label.replace(/ \(monthly\)$/, "") : (etype?.label ?? wf.label)} · ${monthName(ym)}`;
  } else if (wf.group === "tour") {
    sessions = tourOf(calendar, settings, typeId, ev);
    const a = sessions[0].start;
    const b = sessions[sessions.length - 1].end ?? sessions[sessions.length - 1].start;
    key = `${typeId}-${a}`;
    name = `${wf.label} · ${fmtDate(a)}${b !== a ? ` – ${fmtDate(b)}` : ""} ${b.slice(0, 4)}`;
  }
  const first = sessions[0].start;
  // Main steps and their subtasks: which stage scope each step is in, and how many subtasks each main step has.
  const scopeOf = new Map(
    wf.stages.flatMap((st) => st.steps.map((x) => [x.id, st.scope] as const)),
  );
  const subCount = new Map<string, number>();
  for (const st of wf.stages)
    for (const x of st.steps)
      if (x.parent) subCount.set(x.parent, (subCount.get(x.parent) ?? 0) + 1);
  const stages: ProposedStage[] = wf.stages.map((stage, index) => {
    const targets = stage.scope === "session" ? sessions : [sessions[0]];
    const tasks: ProposedTask[] = [];
    for (const s of targets) {
      for (const step of stage.steps) {
        if (step.months?.length && !step.months.includes(Number(s.start.slice(5, 7)))) continue;
        const due = dueFor(step.when, s, first);
        const role = roleForStep(roles, wfId, step.id);
        const suffix = stage.scope === "session" ? `-${s.start}` : "";
        tasks.push({
          key: step.id + suffix,
          stepId: step.id,
          title:
            (wf.monthly ? forMonth(step.t, sessions[0].start.slice(0, 7)) : step.t) +
            (stage.scope === "session" && sessions.length > 1 ? ` · ${fmtDate(s.start)}` : ""),
          comp: step.c ?? "",
          rule: step.txt,
          due,
          when: step.when,
          session: stage.scope === "session" ? s.start : null,
          ownerRole: step.owner ?? "",
          roleId: role?.id ?? null,
          roleTitle: role?.title ?? null,
          defaultOwner: roleHolder(roles, role),
          desc: step.desc ?? "",
          src: step.src ?? "",
          flag: step.flag ?? "",
          gate: step.gate ?? "",
          past: !!due && due < now,
          // A per-session prerequisite means the same session's task (in any per-session stage); a
          // once-a-month step that waits for a per-session step waits for every session's task.
          after: (step.after ?? []).flatMap((id) =>
            scopeOf.get(id) !== "session"
              ? [id]
              : stage.scope === "session"
                ? [id + suffix]
                : sessions.map((x) => `${id}-${x.start}`),
          ),
          needs: step.needs ?? [],
          weekendFrom: (() => {
            const raw = ruleDate(step.when, s, first);
            return raw && raw !== due ? raw : null;
          })(),
          // (A main task is never left out this way: it only collects its steps.)
          closedDay:
            !!due && isEventDay(step.when) && !!officeClosureOn(due) && !subCount.has(step.id),
          // A subtask's main task is the same session's (or the month's, when the main step is once a month).
          parentKey: step.parent
            ? step.parent + (scopeOf.get(step.parent) === "session" ? suffix : "")
            : null,
          subtasks: subCount.get(step.id) ?? 0,
          closedFor: (() => {
            const raw = ruleDate(step.when, s, first);
            if (!raw || raw === due || isEventDay(step.when)) return null;
            const c = officeClosureOn(raw) ?? officeClosureOn(toWeekday(raw));
            return c ? (c.title ?? "Office closed") : null;
          })(),
        });
      }
    }
    const dated = tasks
      .map((t) => t.due)
      .filter((d): d is string => !!d)
      .sort();
    return {
      name: stage.name,
      scope: stage.scope,
      index,
      tasks,
      workStart: dated[0] ?? null,
      due: dated[dated.length - 1] ?? null,
    };
  });
  const tierId = tierOf(ref, settings, wf.type);
  const tier = tierId ? (ref.TIERS[tierId] ?? null) : null;
  const prepStart = tier?.leadDays ? addDays(first, -tier.leadDays) : null;
  const earliest =
    stages
      .map((s) => s.workStart)
      .filter((d): d is string => !!d)
      .sort()[0] ?? null;
  return {
    key,
    name,
    event: ev,
    sessions,
    wfId,
    wf,
    stages,
    tier,
    prepStart,
    earliest,
    leadConflict: !!(prepStart && earliest && earliest < prepStart),
  };
}

/** The tour an event belongs to: events of the same type, each within TOUR_GAP_DAYS of the next. */
const TOUR_GAP_DAYS = 10;
function tourOf(calendar: CalEvent[], settings: EventSettings, typeId: string, ev: CalEvent) {
  const same = calendar
    .filter((e) => typeOfEvent(e, settings) === typeId)
    .sort((a, b) => a.start.localeCompare(b.start));
  const tours: CalEvent[][] = [];
  for (const e of same) {
    const cur = tours[tours.length - 1];
    const last = cur?.[cur.length - 1];
    if (last && e.start <= addDays(last.end ?? last.start, TOUR_GAP_DAYS)) cur.push(e);
    else tours.push([e]);
  }
  return tours.find((t) => t.some((e) => e.key === ev.key)) ?? [ev];
}

// ----- When a linked calendar event changes -----

export interface EventChange {
  project: Project;
  kind: "moved" | "renamed" | "removed";
  from: { title: string; start: string; end: string | null };
  to: CalEvent | null;
  /** Open, rule-based tasks and their recalculated dates (`rule` = the rule's date, `to` = the deadline,
   *  brought forward when the assignee is on leave). */
  recalc: {
    task: Task;
    from: string | null;
    to: string | null;
    rule: string | null;
    leave: LeaveMove | null;
  }[];
  /** Open tasks left alone: an agreed revised target, or no rule to recalculate from. */
  flagged: Task[];
}

/** Compare a workflow project's saved event with the calendar today. Monthly (Workshop Wednesday) projects
 *  cover several sessions, so for those only removal is reported; their dates are reviewed by hand. */
export function eventChange(
  pr: Project,
  tasks: Task[],
  byKey: Map<string, CalEvent>,
  leave?: LeaveByPerson,
): EventChange | null {
  if (
    !pr.event?.key ||
    /-month-\d{4}-\d{2}$/.test(pr.event.key) ||
    pr.event.key.startsWith("nztour-") ||
    pr.event.key.startsWith("austour-") ||
    pr.event.key.startsWith("removed:")
  )
    return null;
  const now = byKey.get(pr.event.key) ?? null;
  const from = { title: pr.event.title, start: pr.event.start, end: pr.event.end ?? null };
  if (!now) return { project: pr, kind: "removed", from, to: null, recalc: [], flagged: [] };
  const moved = now.start !== from.start || (now.end ?? null) !== (from.end ?? null);
  if (!moved && now.title === from.title) return null;
  const open = tasks.filter((t) => t.project_id === pr.id && t.status !== "done");
  const recalc: EventChange["recalc"] = [];
  const flagged: Task[] = [];
  if (moved) {
    for (const t of open) {
      const rule = t.due_rule as (WhenRule & { session?: string | null }) | null;
      if (!rule || t.revised_due) {
        if (t.source === "workflow") flagged.push(t);
        continue;
      }
      const ruleDue = dueFor(rule, { start: now.start, end: now.end }, now.start);
      const lm = leaveMove({ due: ruleDue, when: rule }, t.person_id, leave);
      const to = lm?.due ?? ruleDue;
      if (to !== t.due || ruleDue !== t.original_due)
        recalc.push({ task: t, from: t.due, to, rule: ruleDue, leave: lm });
    }
  }
  return { project: pr, kind: moved ? "moved" : "renamed", from, to: now, recalc, flagged };
}
