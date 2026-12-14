// "Rules for event": the defaults the Add event form fills in when an event type is chosen.
// Source: the team's "Rules for event" sheet (Dec 2026). Everything stays editable in the form.
import { AUDIENCES, type Audience } from "@/lib/calendar-views";

export type EventAudience = "all" | "platinum";
export const AUDIENCE_LABEL: Record<EventAudience, string> = {
  all: "All",
  platinum: "Platinum members only",
};

export const TIME_ZONES = ["Sydney time", "Auckland time", "Manila time"] as const;
export type TimeZoneLabel = (typeof TIME_ZONES)[number] | "";

export interface EventRule {
  start: string; // HH:MM
  end: string; // HH:MM
  timeZone: TimeZoneLabel;
  url: string;
  showIn: Audience[];
  audience: EventAudience;
  location: string;
  /** A fixed speaker / presenter (filled in, still editable). */
  speaker?: string;
}

const ALL_CALENDARS = [...AUDIENCES];

/** Keyed by calendar category id. */
export const EVENT_RULES: Record<string, EventRule> = {
  workshop: {
    start: "10:00",
    end: "11:30",
    timeZone: "Sydney time",
    url: "https://bburl.co/workshopwednesday",
    showIn: ALL_CALENDARS,
    audience: "all",
    location: "Online",
  },
  deepdive: {
    start: "09:00",
    end: "12:00",
    timeZone: "Sydney time",
    url: "",
    showIn: ALL_CALENDARS,
    audience: "all",
    location: "Online",
  },
  marketingmonday: {
    start: "14:00",
    end: "15:00",
    timeZone: "",
    url: "",
    showIn: ALL_CALENDARS,
    audience: "all",
    location: "Online",
  },
  funwithai: {
    start: "10:00",
    end: "11:30",
    timeZone: "Sydney time",
    url: "https://bburl.co/workshopwednesday",
    showIn: ALL_CALENDARS,
    audience: "all",
    location: "Online",
    speaker: "Andrew Wadsworth",
  },
  dale: {
    start: "14:00",
    end: "15:00",
    timeZone: "Sydney time",
    url: "https://zoomwithdale.com",
    showIn: ALL_CALENDARS,
    audience: "platinum",
    location: "Online",
  },
  // "Conference" in the sheet = the Business Blueprint (Platinum & Gold) conference days.
  blueprint: {
    start: "09:00",
    end: "17:00",
    timeZone: "Sydney time",
    url: "",
    showIn: ALL_CALENDARS,
    audience: "all",
    location: "Online, In-person, Watch party",
  },
  masterclass: {
    start: "09:00",
    end: "17:00",
    timeZone: "Sydney time",
    url: "",
    showIn: ALL_CALENDARS,
    audience: "platinum",
    location: "Online, In-person, Watch party",
  },
  roundtable: {
    start: "09:00",
    end: "17:00",
    timeZone: "Sydney time",
    url: "",
    showIn: ALL_CALENDARS,
    audience: "platinum",
    location: "In-person",
  },
  onlineroundtable: {
    start: "09:00",
    end: "17:00",
    timeZone: "Sydney time",
    url: "",
    showIn: ALL_CALENDARS,
    audience: "platinum",
    location: "Online",
  },
  // Dec 2026 calendar update: full-day events, 9am–5pm Sydney time.
  ausevents: {
    start: "09:00",
    end: "17:00",
    timeZone: "Sydney time",
    url: "",
    showIn: ALL_CALENDARS,
    audience: "all",
    location: "In-person",
  },
  wealth: {
    start: "09:00",
    end: "17:00",
    timeZone: "Sydney time",
    url: "",
    showIn: ALL_CALENDARS,
    audience: "all",
    location: "Online",
  },
  workweek: {
    start: "09:00",
    end: "17:00",
    timeZone: "Sydney time",
    url: "",
    showIn: ALL_CALENDARS,
    audience: "all",
    location: "The Philippines",
  },
};

export const ruleFor = (categoryId: string): EventRule | undefined => EVENT_RULES[categoryId];

/** "10:00 – 11:30 (Sydney time)" */
export const formatTime = (start: string, end: string, timeZone: TimeZoneLabel) =>
  `${start} – ${end}${timeZone ? ` (${timeZone})` : ""}`;

/** The time zone written after a saved time, if any. */
export const timeZoneOf = (time?: string): TimeZoneLabel => {
  const m = (time ?? "").match(/\(([^)]+ time)\)\s*$/i);
  const found = TIME_ZONES.find((z) => z.toLowerCase() === m?.[1]?.toLowerCase());
  return found ?? "";
};

// ----- Repeating events -----

export type Repeat = "none" | "daily" | "weekly" | "fortnightly" | "monthly" | "annual";

const toUtc = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => iso(toUtc(d) + n * 864e5);

/** The same weekday, same week of the month (e.g. 2nd Wednesday), in the month `monthsAhead` from `start`. */
function nthWeekdayOfMonth(start: string, monthsAhead: number): string | null {
  const d = new Date(toUtc(start));
  const nth = Math.ceil(d.getUTCDate() / 7);
  const weekday = d.getUTCDay();
  const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + monthsAhead, 1));
  const offset = (weekday - first.getUTCDay() + 7) % 7;
  const day = 1 + offset + (nth - 1) * 7;
  const result = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), day));
  return result.getUTCMonth() === first.getUTCMonth() ? iso(result.getTime()) : null; // no 5th weekday that month
}

/** The same date `yearsAhead` years on (29 February only falls in leap years). */
function sameDateYearsAhead(start: string, yearsAhead: number): string | null {
  const y = +start.slice(0, 4) + yearsAhead;
  const d = `${y}${start.slice(4)}`;
  return iso(toUtc(d)) === d ? d : null;
}

export const MAX_REPEATS = 60;

/** Start dates for a repeating event, from `start` up to and including `until`. */
export function repeatDates(start: string, repeat: Repeat, until: string): string[] {
  if (repeat === "none" || !until || until < start) return [start];
  const out: string[] = [];
  for (let i = 0; out.length < MAX_REPEATS; i++) {
    const d =
      repeat === "daily"
        ? addDays(start, i)
        : repeat === "weekly"
          ? addDays(start, 7 * i)
          : repeat === "fortnightly"
            ? addDays(start, 14 * i)
            : repeat === "annual"
              ? sameDateYearsAhead(start, i)
              : nthWeekdayOfMonth(start, i);
    if (d === null) {
      if (i > 24) break;
      continue;
    }
    if (d > until) break;
    out.push(d);
  }
  return out;
}

/** e.g. "2nd Wednesday" for monthly repeats. */
export function monthlyLabel(start: string) {
  if (!start) return "Monthly";
  const d = new Date(toUtc(start));
  const nth = Math.ceil(d.getUTCDate() / 7);
  const names = ["1st", "2nd", "3rd", "4th", "5th"];
  return `Monthly on the ${names[nth - 1]} ${d.toLocaleDateString("en-AU", { weekday: "long", timeZone: "UTC" })}`;
}

export const shiftDate = (d: string, days: number) => addDays(d, days);
export const daysBetween = (a: string, b: string) => Math.round((toUtc(b) - toUtc(a)) / 864e5);
