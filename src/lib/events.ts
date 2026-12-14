import type { Audience, LeaveStatus, TeamKind } from "./calendar-views";
import { ruleFor } from "./event-rules";

export type CategoryGroup = "live" | "travel" | "marketing" | "ops";

export interface EventCategory {
  id: string;
  label: string;
  color: string; // hex value
  text?: "light" | "dark";
  /** which filter group this type belongs to */
  group?: CategoryGroup;
}

export const CATEGORY_GROUPS: { id: CategoryGroup; label: string }[] = [
  { id: "live", label: "Live Programs" },
  { id: "travel", label: "Travel & Availability" },
  { id: "marketing", label: "Marketing & Campaigns" },
  { id: "ops", label: "Internal & Operations" },
];

export const groupOf = (c: EventCategory): CategoryGroup => c.group ?? "live";

export const categories: EventCategory[] = [
  { id: "deepdive", label: "Deep Dive", color: "#941651", text: "light", group: "live" },
  { id: "blueprint", label: "Business Blueprint (Platinum & Gold)", color: "#2571AC", text: "light", group: "live" },
  { id: "masterclass", label: "Masterclass Days (Platinum Only)", color: "#606060", text: "light", group: "live" },
  { id: "roundtable", label: "Round Table Days (Platinum Only)", color: "#AAAAAA", text: "dark", group: "live" },
  { id: "onlineroundtable", label: "Online Round Table Day (Platinum Only)", color: "#E7E8E7", text: "dark", group: "live" },
  { id: "conference", label: "Int'l Conference", color: "#FF2F92", text: "light", group: "live" },
  { id: "workshop", label: "Workshop Wednesday", color: "#0433FF", text: "light", group: "live" },
  { id: "marketingmonday", label: "Marketing Monday", color: "#7B3FE4", text: "light", group: "live" },
  { id: "funwithai", label: "Fun with AI Friday", color: "#00B4D8", text: "dark", group: "live" },
  { id: "ai", label: "AI Monthly", color: "#009193", text: "light", group: "live" },
  { id: "dale", label: "Dale Direct (Platinum Only)", color: "#FEA800", text: "dark", group: "live" },
  { id: "wealth", label: "Wealth Building Summit $$$", color: "#74B943", text: "dark", group: "live" },
  { id: "igrow", label: "iGROW in the Philippines", color: "#FF5C00", text: "light", group: "live" },
  { id: "charity", label: "BB Charity Bike Ride", color: "#531B93", text: "light", group: "live" },
  { id: "ateam", label: "AUS A-Team Meetings", color: "#EEBCB4", text: "dark", group: "live" },
  { id: "nzateam", label: "NZ A-Team Meetings", color: "#B9C9F2", text: "dark", group: "live" },
  { id: "workweek", label: "Work Week @ WrkPod", color: "#00D7A7", text: "dark", group: "live" },
  { id: "scool", label: "BIG S'Cool Walk", color: "#76D6FF", text: "dark", group: "live" },
  { id: "masters", label: "Masters Retreat", color: "#EE9622", text: "dark", group: "live" },
  { id: "holiday", label: "Main Public Holiday (AU)", color: "#FFFB00", text: "dark", group: "live" },
  { id: "nzevents", label: "NZ Events", color: "#578726", text: "light", group: "live" },
  { id: "ausevents", label: "AUS Events", color: "#D4FB79", text: "dark", group: "live" },
  { id: "fasttrack", label: "Fast Track", color: "#9D45B8", text: "light", group: "live" },
  { id: "nzfasttrack", label: "NZ Fast Track", color: "#D783FF", text: "dark", group: "live" },
  // Live programs (additions)
  { id: "tour", label: "Tour", color: "#1B7F79", text: "light", group: "live" },
  { id: "xmas", label: "XMAS", color: "#C1121F", text: "light", group: "live" },
  { id: "onebrain", label: "1Brain Launch", color: "#4C1D95", text: "light", group: "live" },
  { id: "mastersbalesin", label: "Masters Retreat Balesin", color: "#F4A261", text: "dark", group: "live" },
  { id: "adventureclub", label: "Adventure Club", color: "#0E7490", text: "light", group: "live" },
  { id: "emergingleaders", label: "Emerging Leaders Deep Dives", color: "#D17CF5", text: "dark", group: "live" },
  { id: "elplanning", label: "Emerging Leaders Planning Days", color: "#2EE6F0", text: "dark", group: "live" },
  { id: "elmastermind", label: "Emerging Leaders Master Mind", color: "#D6F57A", text: "dark", group: "live" },
  { id: "elhotseat", label: "Emerging Leaders Hot Seat Panel Days", color: "#B3B3B3", text: "dark", group: "live" },
  // Travel & availability
  { id: "daletravel", label: "Dale Travel", color: "#8D6E63", text: "light", group: "travel" },
  { id: "deantravel", label: "Dean Travel", color: "#5D4037", text: "light", group: "travel" },
  { id: "teamaway", label: "Team Away", color: "#B0BEC5", text: "dark", group: "travel" },
  { id: "publicholiday", label: "Public Holiday", color: "#FFD54F", text: "dark", group: "travel" },
  { id: "teambirthday", label: "Team Birthday", color: "#F48FB1", text: "dark", group: "travel" },
  { id: "teamonleave", label: "Team on Leave", color: "#A1887F", text: "light", group: "travel" },
  { id: "teamtravel", label: "Travel", color: "#1B7F79", text: "light", group: "travel" },
  // Marketing & launches
  { id: "marketingcampaign", label: "Marketing Campaign", color: "#E91E63", text: "light", group: "marketing" },
  { id: "productlaunch", label: "Product Launch", color: "#7C3AED", text: "light", group: "marketing" },
  { id: "fbads", label: "FB Ads Window", color: "#1877F2", text: "light", group: "marketing" },
  { id: "weeklynewsletter", label: "Weekly Newsletter", color: "#0E9F6E", text: "light", group: "marketing" },
  // Not a calendar entry: the Team calendar's email send-outs (newsletters, members update, event promo emails).
  { id: "emailsendout", label: "Email send-out", color: "#0E9F6E", text: "light", group: "marketing" },
  { id: "membersupdate", label: "Monthly Members Update", color: "#0BA5C0", text: "light", group: "marketing" },
  // Internal operations
  { id: "internalmeeting", label: "Internal Meeting", color: "#90A4AE", text: "dark", group: "ops" },
  { id: "bigteammeeting", label: "Big Team Meeting", color: "#37474F", text: "light", group: "ops" },
  { id: "quarterlyfocus", label: "Quarterly Focus", color: "#00897B", text: "light", group: "ops" },
];



export const categoryById = Object.fromEntries(categories.map((c) => [c.id, c])) as Record<
  string,
  EventCategory
>;

/**
 * Merge team-defined event types into the shared category registry at runtime.
 * Mutates in place so every module importing `categories`/`categoryById` sees them.
 */
export function registerCategories(extra: EventCategory[]) {
  for (const c of extra) {
    if (c.label.trim().toLowerCase() === "events") continue;
    const existing = categories.findIndex((x) => x.id === c.id);
    if (existing >= 0) categories[existing] = c;
    else categories.push(c);
    categoryById[c.id] = c;
  }
}

export interface CalendarEvent {
  id: string;
  showIn?: Audience[];
  teamKind?: TeamKind;
  ownerId?: string;
  personName?: string;
  leaveStatus?: LeaveStatus;
  revision?: number;
  /** Stable relational key shared by every daily occurrence in a multi-day event. */
  seriesId?: string;
  title: string;
  date: string; // yyyy-MM-dd (start)
  endDate?: string; // yyyy-MM-dd inclusive
  time: string;
  location: string;
  category: string;
  /** optional per-day category overrides for multi-day events (index 0 = first day) */
  dayCategories?: string[];
  description: string;
  /** optional destination link — only set on team-created events */
  url?: string;
  actionLabel?: string;
  speaker?: string;
  /** short label rendered inside the wall-planner block */
  short?: string;
  /** Who the event is for: everyone, or Platinum members only. */
  audience?: "all" | "platinum";
}

/** Existing span-based events use their stable event id as a deterministic series id. */
export const seriesIdOf = (event: Pick<CalendarEvent, "id" | "seriesId">) =>
  event.seriesId ?? event.id;

const daysBetween = (from: string, to: string) => {
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  return Math.round(
    (Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000,
  );
};

/** Category id for an event on a specific calendar day (honours per-day overrides). */
export function categoryOn(event: CalendarEvent, iso: string) {
  if (!event.dayCategories) return event.category;
  const i = daysBetween(event.date, iso);
  return event.dayCategories[i] ?? event.category;
}

/** Hex colour for an event on a specific calendar day. */
export const colorOn = (event: CalendarEvent, iso: string) =>
  categoryById[categoryOn(event, iso)]?.color ?? categoryById[event.category]?.color;





const deepDives: [string, string][] = [
  ["2026-01-14", "January"],
  ["2026-02-11", "February"],
  ["2026-03-18", "March"],
  ["2026-04-29", "April"],
  ["2026-05-20", "May"],
  ["2026-06-17", "June"],
  ["2026-07-15", "July"],
  ["2026-08-19", "August"],
  ["2026-09-23", "September"],
  ["2026-10-21", "October"],
  ["2026-11-19", "November"],
  ["2026-12-09", "December"],
];

const workshopWednesdays = [
  "2026-01-07",
  "2026-02-04",
  "2026-03-11",
  "2026-04-08",
  "2026-05-06",
  "2026-06-10",
  "2026-07-08",
  "2026-08-12",
  "2026-09-09",
  "2026-10-14",
  "2026-11-04",
  "2026-12-16",
];

export const events: CalendarEvent[] = [
  ...deepDives.map<CalendarEvent>(([date, month]) => ({
    id: `dd-${date}`,
    title: `Deep Dive — ${month}`,
    date,
    time: "9:00am – 4:00pm AEST",
    location: "Online",
    category: "deepdive",
    short: "DEEP DIVE",
    description:
      "A full-day working session on the core drivers of your business, with implementation time and live coaching.",
  })),
  ...workshopWednesdays.map<CalendarEvent>((date) => ({
    id: `ww-${date}`,
    title: "Workshop Wednesday",
    date,
    time: "10:00am – 12:00pm AEST",
    location: "Online",
    category: "workshop",
    description: "Monthly hands-on workshop covering a single operational theme end to end.",
  })),
  {
    id: "dale-jan",
    title: "Dale Direct",
    date: "2026-01-21",
    time: "14:00 – 15:00 (Sydney time)",
    location: "Online — Platinum only",
    category: "dale",
    description: "Direct Q&A session with Dale for Platinum members.",
  },
  {
    id: "dale-feb",
    title: "Dale Direct",
    date: "2026-02-18",
    time: "14:00 – 15:00 (Sydney time)",
    location: "Online — Platinum only",
    category: "dale",
    description: "Direct Q&A session with Dale for Platinum members.",
  },
  {
    id: "conf-feb",
    title: "Conference In-Person",
    date: "2026-02-16",
    endDate: "2026-02-19",
    time: "All days",
    location: "In-person",
    category: "masterclass",
    dayCategories: ["masterclass", "blueprint", "blueprint", "roundtable"],
    short: "CONFERENCE In-Person",
    description: "Four-day in-person conference: Masterclass days, Round Table and member sessions.",
  },
  {
    id: "conf-fiji",
    title: "Business Blueprint Int'l Conference",
    date: "2026-04-14",
    endDate: "2026-04-18",
    time: "All days",
    location: "Fiji",
    category: "conference",
    short: "Business Blueprint Int'l Conference",
    description:
      "The flagship in-person conference of the year, hosted in Fiji across five days of sessions and networking.",
  },
  {
    id: "conf-jul",
    title: "Conference In-Person",
    date: "2026-07-27",
    endDate: "2026-07-30",
    time: "All days",
    location: "In-person",
    category: "masterclass",
    dayCategories: ["masterclass", "blueprint", "blueprint", "roundtable"],
    short: "CONFERENCE In-Person",
    description: "Mid-year in-person conference with Masterclass and Round Table days.",
  },
  {
    id: "conf-nov",
    title: "Conference In-Person",
    date: "2026-11-09",
    endDate: "2026-11-12",
    time: "All days",
    location: "In-person",
    category: "masterclass",
    dayCategories: ["masterclass", "blueprint", "blueprint", "roundtable"],
    short: "CONFERENCE In-Person",
    description: "Final in-person conference of the year, closing out the 2026 program.",
  },
  {
    id: "easter",
    title: "Easter Weekend",
    date: "2026-04-03",
    endDate: "2026-04-06",
    time: "All days",
    location: "Australia",
    category: "holiday",
    short: "EASTER WEEKEND",
    description: "Public holiday period — no scheduled sessions.",
  },
  {
    id: "igrow",
    title: "iGROW in the Philippines",
    date: "2026-06-02",
    endDate: "2026-06-03",
    time: "All days",
    location: "Philippines",
    category: "igrow",
    short: "iGROW",
    description: "Visit and train your team in the Philippines during the iGROW program.",
  },
  {
    id: "workweek-jun",
    title: "Work Week @ WrkPod",
    date: "2026-06-01",
    endDate: "2026-06-05",
    time: "All days",
    location: "The Philippines",
    category: "workweek",
    description: "A focused week working alongside your offshore team at WrkPod.",
  },
  {
    id: "workweek-oct",
    title: "Work Week @ WrkPod",
    date: "2026-10-01",
    endDate: "2026-10-02",
    time: "All days",
    location: "The Philippines",
    category: "workweek",
    description: "A focused week working alongside your offshore team at WrkPod.",
  },
  {
    id: "charity",
    title: "Blueprint Charity Bike Ride",
    date: "2026-09-11",
    endDate: "2026-09-16",
    time: "All days",
    location: "Australia",
    category: "charity",
    short: "BLUEPRINT CHARITY BIKE",
    description: "Six days on the bike raising funds for the Blueprint charity partners.",
  },
  {
    id: "scool",
    title: "BIG S'Cool Walk",
    date: "2026-09-24",
    endDate: "2026-09-26",
    time: "All days",
    location: "Australia",
    category: "scool",
    short: "BIG S'COOL WALK",
    description: "Three-day charity walk supporting education programs.",
  },
  {
    id: "masters",
    title: "MASTERS Retreat '26 (TBC)",
    date: "2026-12-02",
    endDate: "2026-12-04",
    time: "All days",
    location: "TBC",
    category: "masters",
    short: "MASTERS Retreat (TBC)",
    description: "Invitation-only retreat closing out the year with the MASTERS cohort.",
  },
  {
    id: "xmas",
    title: "Christmas",
    date: "2026-12-25",
    endDate: "2026-12-26",
    time: "All days",
    location: "Australia",
    category: "holiday",
    short: "XMAS",
    description: "Public holiday period — office closed.",
  },
  {
    id: "wealth-apr",
    title: "Wealth Building Summit",
    date: "2026-04-25",
    time: "All day",
    location: "In-person",
    category: "wealth",
    description: "A full day on building and protecting wealth outside the business.",
  },
  {
    id: "ai-apr",
    title: "AI Monthly",
    date: "2026-04-22",
    time: "11:00am AEST",
    location: "Online",
    category: "ai",
    description: "Monthly session on applying AI tooling inside your operations.",
  },

  // --- Additional dates transcribed from the 2026 wall planner ---
  ...[
    "2026-02-03", "2026-02-05",
    "2026-03-03", "2026-03-05",
    "2026-04-07", "2026-04-09",
    "2026-05-05", "2026-05-07",
    "2026-07-07", "2026-07-09",
    "2026-08-04", "2026-08-06",
    "2026-09-08", "2026-09-10",
    "2026-10-06", "2026-10-08",
    "2026-11-03", "2026-11-05",
    "2026-12-08", "2026-12-10",
  ].map<CalendarEvent>((date) => ({
    id: `ateam-${date}`,
    title: "A-Team Meeting",
    date,
    time: "All day",
    location: "Internal",
    category: "ateam",
    description: "Internal A-Team meeting.",
  })),
  ...[
    "2026-01-21",
    "2026-03-04",
    "2026-04-01",
    "2026-05-13",
    "2026-07-01",
    "2026-07-22",
    "2026-08-05",
    "2026-09-02",
    "2026-10-07",
    "2026-12-02",
  ].map<CalendarEvent>((date) => ({
    id: `ww-${date}`,
    title: "Workshop Wednesday",
    date,
    time: "10:00am – 12:00pm AEST",
    location: "Online",
    category: "workshop",
    description: "Monthly hands-on workshop covering a single operational theme end to end.",
  })),
  ...[
    "2026-01-28",
    "2026-02-25",
    "2026-03-25",
    "2026-05-27",
    "2026-06-24",
    "2026-08-26",
    "2026-09-30",
    "2026-10-28",
    "2026-11-25",
  ].map<CalendarEvent>((date) => ({
    id: `ai-${date}`,
    title: "AI Monthly",
    date,
    time: "11:00am AEST",
    location: "Online",
    category: "ai",
    description: "Monthly session on applying AI tooling inside your operations.",
  })),
  ...[
    "2026-03-25",
    "2026-04-08",
    "2026-05-27",
    "2026-06-24",
    "2026-07-22",
    "2026-08-26",
    "2026-09-30",
    "2026-10-28",
    "2026-11-25",
    "2026-12-16",
  ].map<CalendarEvent>((date) => ({
    id: `dale-${date}`,
    title: "Dale Direct",
    date,
    time: "14:00 – 15:00 (Sydney time)",
    location: "Online — Platinum only",
    category: "dale",
    description: "Direct Q&A session with Dale for Platinum members.",
  })),
  ...[
    ["2026-01-01", "New Year's Day"],
    ["2026-04-25", "ANZAC Day"],
    ["2026-06-08", "King's Birthday"],
    ["2026-10-05", "Labour Day"],
  ].map<CalendarEvent>(([date, title]) => ({
    id: `hol-${date}`,
    title,
    date,
    time: "All day",
    location: "Australia",
    category: "holiday",
    description: "Public holiday — no scheduled sessions.",
  })),
  {
    id: "workweek-jan",
    title: "Work Week @ WrkPod",
    date: "2026-01-26",
    endDate: "2026-01-30",
    time: "All days",
    location: "The Philippines",
    category: "workweek",
    description: "A focused week working alongside your offshore team at WrkPod.",
  },
  {
    id: "workweek-sep",
    title: "Work Week @ WrkPod",
    date: "2026-09-28",
    endDate: "2026-09-30",
    time: "All days",
    location: "The Philippines",
    category: "workweek",
    description: "A focused week working alongside your offshore team at WrkPod.",
  },
];

// Built-in events get their audience from the "Rules for event" (Platinum only for Dale Direct and the
// Platinum days). Multi-day conferences mix Platinum and All days, so they're left without one.
for (const e of events) {
  if (!e.audience && !e.dayCategories) e.audience = ruleFor(e.category)?.audience;
}


const addDays = (iso: string, n: number) => {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, m - 1, d + n);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
};

export const eventsByDate: Record<string, CalendarEvent[]> = {};
for (const e of events) {
  let cur = e.date;
  const end = e.endDate ?? e.date;
  let guard = 0;
  while (guard++ < 60) {
    (eventsByDate[cur] ||= []).push(e);
    if (cur === end) break;
    cur = addDays(cur, 1);
  }
}

export const CALENDAR_YEAR = 2026;
export const CALENDAR_TITLE = "BB Operations";
export const CALENDAR_UPDATED = "Updated 7 May 2026";
