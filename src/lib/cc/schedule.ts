// Scheduling rules for generated work: weekdays only, and deadlines kept off the assignee's approved leave.
import { addDays, fmtDate, isWeekend, toWeekday, today } from "./dates";
import type { Person } from "./types";

/** One approved leave entry from the team calendar (cc_approved_leave). */
export interface LeaveRow {
  person_name: string | null;
  owner_email: string | null;
  start_date: string;
  end_date: string;
}
export interface Leave {
  start: string;
  end: string;
}
/** Approved leave by Command Centre person id. */
export type LeaveByPerson = Map<string, Leave[]>;

const first = (s: string) => s.trim().split(/\s+/)[0]?.toLowerCase() ?? "";

/** Match leave to people: the account that entered it (its email is the person's email), else the name on
 *  the entry (full name, then first name, then a unique first-name start such as "Bell" for "Belle").
 *  Entries that match no one, or more than one person, are left out. */
export function leaveByPerson(rows: LeaveRow[], people: Person[]): LeaveByPerson {
  const out: LeaveByPerson = new Map();
  const active = people.filter((p) => p.active);
  const byEmail = new Map(
    active.filter((p) => p.email).map((p) => [p.email!.trim().toLowerCase(), p.id]),
  );
  const only = (list: Person[]) => (list.length === 1 ? list[0].id : null);
  for (const r of rows) {
    let id = (r.owner_email && byEmail.get(r.owner_email)) || null;
    const name = (r.person_name ?? "").trim().toLowerCase();
    if (!id && name) {
      const f = first(name);
      id =
        only(active.filter((p) => p.name.trim().toLowerCase() === name)) ??
        only(active.filter((p) => first(p.name) === f)) ??
        (f.length >= 3 ? only(active.filter((p) => first(p.name).startsWith(f))) : null);
    }
    if (!id) continue;
    out.set(id, [...(out.get(id) ?? []), { start: r.start_date, end: r.end_date }]);
  }
  return out;
}

export const onLeave = (leave: LeaveByPerson | undefined, personId: string | null, d: string) =>
  !!personId && !!leave?.get(personId)?.some((l) => d >= l.start && d <= l.end);

const unavailable = (leave: LeaveByPerson | undefined, personId: string | null, d: string) =>
  isWeekend(d) || onLeave(leave, personId, d);

/** Extra working days of handover before the leave starts, when that's still in the future. */
export const LEAVE_BUFFER_DAYS = 1;

export interface LeaveMove {
  /** The deadline to use. */
  due: string;
  /** Set when the deadline was brought forward: the leave it avoids. */
  leave: Leave | null;
}

/** If the assignee is on approved leave on `due`, bring the deadline forward to a working day before the
 *  leave, with one extra working day of handover when that isn't already past. The rule's date (and the
 *  event and milestone dates) stay as they are; only this task's deadline moves. */
export function avoidLeave(
  due: string | null,
  personId: string | null,
  leave: LeaveByPerson | undefined,
  now = today(),
): LeaveMove | null {
  if (!due || !personId || !onLeave(leave, personId, due)) return null;
  const hit = leave!.get(personId)!.find((l) => due >= l.start && due <= l.end)!;
  let d = due;
  while (unavailable(leave, personId, d)) d = addDays(d, -1); // last working day before the leave
  let earlier = d;
  for (let i = 0; i < LEAVE_BUFFER_DAYS; i++) {
    earlier = addDays(earlier, -1);
    while (unavailable(leave, personId, earlier)) earlier = addDays(earlier, -1);
  }
  return { due: avoidClosure(earlier >= now ? earlier : d), leave: hit };
}

export const leaveText = (name: string, l: Leave) =>
  `${name} is on approved leave ${fmtDate(l.start)}${l.end !== l.start ? ` – ${fmtDate(l.end)}` : ""}`;


// ----- Office closures (e.g. the Christmas break) -----
// No workflow task is due, or starts, while the office is closed: its date moves back to the last working day
// before the closure. The dates come from the calendar's "Office closed" entries (category "teamaway"); they're set
// once when the event data loads (loadEventData) and read by the date rules here and in events.ts.

export interface Closure {
  start: string;
  end: string;
  title?: string;
}
let officeClosures: Closure[] = [];
export function setOfficeClosures(list: Closure[]) {
  officeClosures = [...list].sort((a, b) => a.start.localeCompare(b.start));
}
export const officeClosureOn = (d: string): Closure | null =>
  officeClosures.find((c) => d >= c.start && d <= c.end) ?? null;

/** The date itself, or the last working day (Mon–Fri) before the office closure it falls in. */
export function avoidClosure(d: string): string;
export function avoidClosure(d: string | null): string | null;
export function avoidClosure(d: string | null): string | null {
  if (!d) return d;
  let x = d;
  for (let c = officeClosureOn(x); c; c = officeClosureOn(x)) x = toWeekday(addDays(c.start, -1));
  return x;
}
