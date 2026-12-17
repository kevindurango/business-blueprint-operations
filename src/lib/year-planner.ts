import { parseISO } from "date-fns";
import { seriesIdOf, type CalendarEvent } from "@/lib/events";

/** Shared Wall Planner layout rules, used by the on-screen year view (and so the PDF) and the Word export. */
export type ByDate = Record<string, CalendarEvent[]>;

/** Day columns per month row: weekday-aligned, Monday first. */
export const PLANNER_COLS = 37;
export const PLANNER_WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export const isoOf = (y: number, m: number, d: number) =>
  `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** Monday-based column offset of the 1st of the month. */
export const monthOffset = (year: number, month: number) => (new Date(year, month, 1).getDay() + 6) % 7;

/** Does `date` carry an occurrence belonging to the same series as `e`? */
export const hasSeriesOn = (byDate: ByDate, e: CalendarEvent, date: string) =>
  (byDate[date] ?? []).some((other) => seriesIdOf(other) === seriesIdOf(e));

/** How many consecutive days of this event's series run from `day` inside the month row. */
export function runLength(e: CalendarEvent, byDate: ByDate, year: number, month: number, day: number, total: number) {
  let span = 1;
  while (day + span <= total && hasSeriesOn(byDate, e, isoOf(year, month, day + span))) span += 1;
  if (e.endDate) {
    const end = parseISO(e.endDate);
    const lastDay = end.getFullYear() === year && end.getMonth() === month ? end.getDate() : total;
    span = Math.max(span, lastDay - day + 1);
  }
  return Math.max(1, Math.min(span, total - day + 1));
}

/** True when a multi-day event's spanning label starts on this day. */
export function labelStartsOn(e: CalendarEvent, byDate: ByDate, year: number, month: number, day: number) {
  const multiDay =
    (!!e.endDate && e.endDate !== e.date) ||
    hasSeriesOn(byDate, e, isoOf(year, month, day - 1)) ||
    hasSeriesOn(byDate, e, isoOf(year, month, day + 1));
  return Boolean(e.short && multiDay && (day === 1 || !hasSeriesOn(byDate, e, isoOf(year, month, day - 1))));
}

export interface LabelSegment {
  /** First day and number of days the label covers. */
  start: number;
  len: number;
  /** The event's band on those days: its position and the number of events. */
  i: number;
  n: number;
}

/** Where a multi-day event's label goes in this month row: over the longest stretch of days where its colour
 *  band is in the same place (same position, same number of events) and has room for text below the day number.
 *  Null for single-day events. */
export function labelSegment(
  e: CalendarEvent,
  byDate: ByDate,
  year: number,
  month: number,
  day: number,
  total: number,
): LabelSegment | null {
  const sid = seriesIdOf(e);
  const listOn = (d: number) => byDate[isoOf(year, month, d)] ?? [];
  const has = (d: number) => d >= 1 && d <= total && listOn(d).some((o) => seriesIdOf(o) === sid);
  if (!has(day)) return null;
  let rs = day;
  while (has(rs - 1)) rs -= 1;
  let re = day;
  while (has(re + 1)) re += 1;
  if (rs === re && !(e.endDate && e.endDate !== e.date)) return null;
  const segs: LabelSegment[] = [];
  for (let d = rs; d <= re; d++) {
    const list = listOn(d);
    const i = list.findIndex((o) => seriesIdOf(o) === sid);
    const last = segs[segs.length - 1];
    if (last && last.i === i && last.n === list.length) last.len += 1;
    else segs.push({ start: d, len: 1, i, n: list.length });
  }
  // The top band shares its space with the day number, so it only has room for text with one or two events.
  const fits = (s: LabelSegment) => s.i > 0 || s.n <= 2;
  return [...segs].sort(
    (a, b) => Number(fits(b)) - Number(fits(a)) || b.len - a.len || a.start - b.start,
  )[0];
}

/** Shown as a dot beside the day number instead of a colour band (as on the printed planner). */
export const DOT_CATEGORIES = new Set(["adventureclub"]);
/** Coloured in, but with no text: the legend says what they are. */
export const NO_LABEL_CATEGORIES = new Set(["workweek"]);

/** How many days in a row (from this day, within the month) the office is closed. */
export function closedRun(closures: ByDate, year: number, m: number, day: number, total: number) {
  let n = 1;
  while (day + n <= total && closures[isoOf(year, m, day + n)]?.length) n++;
  return n;
}
