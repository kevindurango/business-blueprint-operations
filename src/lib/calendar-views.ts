import type { CalendarEvent } from "./events";

/** The calendars made for one audience. Each shows a fixed list of event types (below). */
export const AUDIENCES = ["members", "aus", "nz", "emerging"] as const;
export type Audience = (typeof AUDIENCES)[number];
export type CalendarView = "master" | Audience | "team";
export const CALENDAR_VIEWS: { id: CalendarView; label: string }[] = [
  { id: "master", label: "Master Calendar" },
  { id: "members", label: "Members" },
  { id: "aus", label: "Aus" },
  { id: "nz", label: "NZ" },
  { id: "emerging", label: "Emerging Leaders" },
  { id: "team", label: "Team" },
];
/** The title used on downloads (PDF and Word): "Members Calendar", "Team Calendar", "Master Calendar"… */
export const calendarTitle = (view: CalendarView) => {
  const label = CALENDAR_VIEWS.find((v) => v.id === view)?.label ?? "Calendar";
  return /calendar$/i.test(label) ? label : `${label} Calendar`;
};
export const audienceLabel = (id: Audience) => CALENDAR_VIEWS.find((v) => v.id === id)?.label ?? id;

/** Event types every member calendar shows (Members, Aus and NZ). */
const MEMBER_TYPES = [
  "masterclass", "blueprint", "roundtable", // Conference Days (the in-person conference and its days)
  "onlineroundtable", // Online Round Table Day
  "dale", // Dale Direct
  "deepdive", // Deep Dive
  "igrow", // iGrow in the Philippines
  "conference", // Int'l Conference
  "workweek", // Work Week @ WrkPod
  "holiday", "publicholiday", // Main Public Holiday (and holidays saved as "Public Holiday")
  "marketingmonday", // Marketing Monday
  "funwithai", // AI Friday
  "wealth", // Wealth Building Summit
  "workshop", // Workshop Wednesday
];
/** Which event types each audience calendar shows. The Master calendar shows everything. */
export const VIEW_TYPES: Record<Audience, string[]> = {
  members: [...MEMBER_TYPES, "masters"], // + Masters Retreat
  aus: [...MEMBER_TYPES, "ausevents", "ateam"], // + AUS Sales Events, AUS A-Team Meetings
  nz: [...MEMBER_TYPES, "nzateam", "nzevents"], // + NZ A-Team Meetings, NZ Sales Events (online and in person)
  emerging: ["workshop", "emergingleaders", "elmastermind", "elhotseat", "elplanning"],
};
/** The Team calendar: annual leave, birthdays, office closures, main public holidays and Dale's travel. */
const TEAM_HOLIDAY_TYPES = ["holiday", "publicholiday"];

/** Event types on hold: not shown on any calendar, not offered in Add event, and no workflow. Saved events are
 *  kept, so taking a type off this list brings them back. */
export const ON_HOLD_TYPES = ["marketingmonday"]; // Marketing Monday (on hold, Dec 2026)
export const isOnHold = (category: string) => ON_HOLD_TYPES.includes(category);

/** Every event type an event uses (a multi-day event can change type from day to day). */
const typesOf = (event: CalendarEvent) => [event.category, ...(event.dayCategories ?? [])];

/** The audience calendars an event appears in, from its type. */
export const viewsForType = (category: string): Audience[] =>
  AUDIENCES.filter((a) => VIEW_TYPES[a].includes(category));

export type TeamKind = "birthday" | "leave" | "travel";
export type LeaveStatus = "pending" | "approved" | "declined";

export function teamKindOf(event: CalendarEvent): TeamKind | undefined {
  if (event.teamKind) return event.teamKind;
  if (event.category === "teambirthday") return "birthday";
  if (event.category === "teamonleave" || event.category === "teamleave") return "leave";
  if (["teamtravel", "daletravel", "deantravel", "teamaway"].includes(event.category)) return "travel";
  return undefined;
}
/** The audience calendars an event appears in (from its type, so it matches the lists above). */
export const showInOf = (event: CalendarEvent): Audience[] =>
  AUDIENCES.filter((a) => typesOf(event).some((c) => VIEW_TYPES[a].includes(c)));
export const eventAudienceHint = (event: CalendarEvent): string => {
  const label = teamKindOf(event) ? teamLabel(event) : event.title;
  if (teamKindOf(event)) return label;
  const audiences = showInOf(event).map(audienceLabel);
  return `${label} · Shows in: ${audiences.length ? audiences.join(", ") : "Master only"}`;
};
/** Dale's and Dean's travel: drawn on the Master calendar as a black line across the days (like the printed
 *  planner), not as an absence circle. Recognised by its type, or by the person's first name. */
const PRINCIPAL_TRAVEL = ["daletravel", "deantravel"];
const PRINCIPALS = ["dale", "dean"];
export const isPrincipalTravel = (event: CalendarEvent) => {
  if (teamKindOf(event) !== "travel") return false;
  if (PRINCIPAL_TRAVEL.includes(event.category)) return true;
  const first = (event.personName || event.title || "").trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  return PRINCIPALS.includes(first);
};
/** Office closed / holiday break ("Team Away" entries): a dark grey lower half of the day on the Master calendar,
 *  like the printed planner, instead of an absence circle. */
export const isOfficeClosed = (event: CalendarEvent) => event.category === "teamaway";
/** Team members' approved leave and travel: an absence circle on the Master calendar. */
export const isAbsence = (event: CalendarEvent) => {
  const kind = teamKindOf(event);
  if (isPrincipalTravel(event) || isOfficeClosed(event)) return false;
  return kind === "travel" || (kind === "leave" && (event.leaveStatus ?? "approved") === "approved");
};
/** Dale's travel (the only travel on the Team calendar). */
export const isDaleTravel = (event: CalendarEvent) =>
  isPrincipalTravel(event) &&
  (event.category === "daletravel" ||
    (event.personName || event.title || "").trim().split(/\s+/)[0]?.toLowerCase() === "dale");
/** A main public holiday (shown on the Team calendar too). */
export const isTeamHoliday = (event: CalendarEvent) => TEAM_HOLIDAY_TYPES.includes(event.category);

export function visibleIn(event: CalendarEvent, view: CalendarView): boolean {
  const kind = teamKindOf(event);
  if (isOnHold(event.category)) return false;
  // Master: every event; team entries are drawn there as absences, travel lines and closures instead.
  if (view === "master") return !kind;
  if (view === "team") {
    if (kind === "leave" || kind === "birthday") return true;
    return isOfficeClosed(event) || isDaleTravel(event) || isTeamHoliday(event);
  }
  if (kind) return false;
  return typesOf(event).some((c) => VIEW_TYPES[view].includes(c));
}
export function canManageTeam(event: CalendarEvent, userId: string | undefined, admin: boolean, teamMember: boolean): boolean {
  const kind = teamKindOf(event);
  return admin || Boolean(teamMember && userId && event.ownerId === userId && (kind === "leave" || kind === "travel"));
}
export const TEAM_TYPES = [
  { id: "birthday" as const, label: "Birthdays", category: "teambirthday" },
  { id: "leave" as const, label: "Annual Leave", category: "teamonleave" },
  { id: "travel" as const, label: "Travel", category: "teamtravel" },
];
export const teamLabel = (event: CalendarEvent) => `${event.personName || event.title} · ${TEAM_TYPES.find((t) => t.id === teamKindOf(event))?.label ?? "Team"}`;