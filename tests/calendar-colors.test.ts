import { expect, test } from "bun:test";
import { calendarColors } from "../src/lib/calendar-colors";
import type { CalendarEvent } from "../src/lib/events";
const event: CalendarEvent = { id: "a", title: "Conference", date: "2026-12-01", category: "blueprint", time: "", location: "", description: "", showIn: ["operations"] };
test("colors include only events in the selected view and year, ranked by occupied dates", () => {
  const dates = { "2026-12-01": [event, { ...event, id: "b", category: "ai" }], "2026-12-02": [event], "2027-01-01": [{ ...event, category: "dale" }] };
  expect(calendarColors(dates, "master", 2026).map((c) => [c.id, c.count])).toEqual([["blueprint", 2], ["ai", 1]]);
  expect(calendarColors(dates, "members", 2026).map((c) => [c.id, c.count])).toEqual([["blueprint", 2]]);
  expect(calendarColors(dates, "emerging", 2026)).toEqual([]);
  expect(calendarColors(dates, "members", 2027).map((c) => c.id)).toEqual(["dale"]);
});
test("per-day conference colors are counted separately", () => {
  const conference = { ...event, dayCategories: ["masterclass", "blueprint", "roundtable"] };
  expect(calendarColors({ "2026-12-01": [conference], "2026-12-02": [conference], "2026-12-03": [conference] }, "master", 2026).map((c) => c.id).sort()).toEqual(["blueprint", "masterclass", "roundtable"]);
});
test("Team colors reflect only available statuses, not other views or unused legend colors", () => {
  const leave: CalendarEvent = { ...event, teamKind: "leave", leaveStatus: "pending" };
  expect(calendarColors({ "2026-12-01": [leave] }, "team", 2026).map((c) => c.label)).toEqual(["Annual Leave (Pending)"]);
  expect(calendarColors({ "2026-12-01": [leave] }, "master", 2026)).toEqual([]);
});