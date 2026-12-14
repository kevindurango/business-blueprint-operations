import { describe, expect, test } from "bun:test";
import { teamFirstName, teamWeekSegments } from "../src/lib/team-presentation";
import type { CalendarEvent } from "../src/lib/events";
import type { ByDate } from "../src/lib/year-planner";

const leave: CalendarEvent = { id: "leave", personName: "Mary Joy Torres", title: "Annual Leave", teamKind: "leave", leaveStatus: "pending", date: "2026-12-04", endDate: "2026-12-07", category: "teamonleave", description: "", time: "", location: "" };
describe("team calendar names and date segments", () => {
  test("uses only the first name", () => {
    expect(teamFirstName(leave)).toBe("Mary");
    expect(teamFirstName({ ...leave, personName: "  Joshua Smith " })).toBe("Joshua");
  });
  test("a Friday to Monday entry splits at the week break, not each day", () => {
    const byDate: ByDate = Object.fromEntries(["2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07"].map((date) => [date, [leave]]));
    const first = teamWeekSegments(["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"], byDate);
    expect(first.segments.map(({ start, span }) => ({ start, span }))).toEqual([{ start: 4, span: 3 }]);
    const next = teamWeekSegments(["2026-12-07", "2026-12-08"], byDate);
    expect(next.segments.map(({ start, span }) => ({ start, span }))).toEqual([{ start: 0, span: 1 }]);
  });
  test("a single-day birthday has one segment and overlaps use separate lanes", () => {
    const birthday: CalendarEvent = { ...leave, id: "birthday", teamKind: "birthday", endDate: undefined };
    const result = teamWeekSegments(["2026-12-04", "2026-12-05"], { "2026-12-04": [leave, birthday], "2026-12-05": [leave] });
    expect(result.segments.map(({ span, lane }) => ({ span, lane }))).toEqual([{ span: 2, lane: 0 }, { span: 1, lane: 1 }]);
    expect(result.lanes).toBe(2);
  });
});
import { birthdayDates } from "../src/lib/team-presentation";
test("birthdays repeat on the same day every year; 29 Feb falls on the 28th in other years", () => {
  const d = birthdayDates("2026-05-28", 3);
  expect(d[0]).toBe("2025-05-28");
  expect(d).toContain("2027-05-28");
  expect(birthdayDates("2028-02-29", 1)).toContain("2027-02-28");
  expect(birthdayDates("2028-02-29", 1)).toContain("2028-02-29");
});
