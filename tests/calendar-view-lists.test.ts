import { describe, expect, test } from "bun:test";
import { CALENDAR_VIEWS, visibleIn, type CalendarView } from "../src/lib/calendar-views";
import type { CalendarEvent } from "../src/lib/events";

const ev = (category: string, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: category,
  title: extra.title ?? category,
  date: "2027-03-01",
  time: "",
  location: "",
  category,
  description: "",
  ...extra,
});
const views = (e: CalendarEvent) =>
  CALENDAR_VIEWS.map((v) => v.id).filter((v) => visibleIn(e, v as CalendarView));

describe("calendar views", () => {
  test("no Operations view; Emerging Leaders and Team are there", () => {
    expect(CALENDAR_VIEWS.map((v) => v.label)).toEqual([
      "Master Calendar", "Members", "Aus", "NZ", "Emerging Leaders", "Team",
    ]);
  });
  test("member events show in Members, Aus and NZ", () => {
    for (const c of ["deepdive", "dale", "onlineroundtable", "igrow", "conference", "workweek", "holiday", "funwithai", "wealth"])
      expect(views(ev(c))).toEqual(c === "holiday" ? ["master", "members", "aus", "nz", "team"] : ["master", "members", "aus", "nz"]);
  });
  test("Marketing Monday is on hold: on no calendar", () => {
    expect(views(ev("marketingmonday"))).toEqual([]);
  });
  test("conference days (multi-day, changing type) show in member calendars", () => {
    expect(views(ev("masterclass", { dayCategories: ["masterclass", "blueprint", "roundtable"] }))).toEqual(["master", "members", "aus", "nz"]);
  });
  test("AUS and NZ only events", () => {
    expect(views(ev("ausevents"))).toEqual(["master", "aus"]);
    expect(views(ev("ateam"))).toEqual(["master", "aus"]);
    expect(views(ev("nzevents"))).toEqual(["master", "nz"]);
    expect(views(ev("nzateam"))).toEqual(["master", "nz"]);
  });
  test("Emerging Leaders calendar", () => {
    for (const c of ["workshop", "emergingleaders", "elmastermind", "elhotseat", "elplanning"])
      expect(views(ev(c))).toEqual(["master", "emerging"]);
  });
  test("Team calendar: leave, birthdays, office closure, public holidays, Dale's travel only", () => {
    expect(views(ev("teamonleave", { teamKind: "leave" }))).toEqual(["team"]);
    expect(views(ev("teambirthday"))).toEqual(["team"]);
    expect(views(ev("teamaway"))).toEqual(["team"]);
    expect(views(ev("daletravel"))).toEqual(["team"]);
    expect(views(ev("teamtravel", { teamKind: "travel", personName: "Dale Beaumont" }))).toEqual(["team"]);
    expect(views(ev("teamtravel", { teamKind: "travel", personName: "Lyn" }))).toEqual([]);
    expect(views(ev("deantravel"))).toEqual([]);
  });
});
