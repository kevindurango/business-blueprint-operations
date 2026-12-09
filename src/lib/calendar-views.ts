import type { CalendarEvent } from "./events";

export const AUDIENCES = ["operations", "members", "aus", "nz"] as const;
export type Audience = (typeof AUDIENCES)[number];
export type CalendarView = "master" | Audience | "team";
export const CALENDAR_VIEWS: { id: CalendarView; label: string }[] = [
  { id: "master", label: "Master Calendar" },
  { id: "operations", label: "Operations" },
  { id: "members", label: "Members" },
  { id: "aus", label: "Aus" },
  { id: "nz", label: "NZ" },
  { id: "team", label: "Team Calendar" },
];
export const audienceLabel = (id: Audience) => CALENDAR_VIEWS.find((v) => v.id === id)?.label ?? id;
export type TeamKind = "birthday" | "leave" | "travel";
export type LeaveStatus = "pending" | "approved" | "declined";

export function teamKindOf(event: CalendarEvent): TeamKind | undefined {
  if (event.teamKind) return event.teamKind;
  if (event.category === "teambirthday") return "birthday";
  if (event.category === "teamonleave") return "leave";
  if (["teamtravel", "daletravel", "deantravel", "teamaway"].includes(event.category)) return "travel";
  return undefined;
}
export const showInOf = (event: CalendarEvent): Audience[] => event.showIn ?? [...AUDIENCES];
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
export function visibleIn(event: CalendarEvent, view: CalendarView): boolean {
  if (teamKindOf(event)) return view === "team";
  return view === "master" || (view !== "team" && showInOf(event).includes(view));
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