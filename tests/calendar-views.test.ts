import { describe, expect, test } from "bun:test";
import { AUDIENCES, canManageTeam, isAbsence, showInOf, visibleIn } from "../src/lib/calendar-views";
import { teamEntrySchema } from "../src/lib/team-entry-schema";
import type { CalendarEvent } from "../src/lib/events";
const base: CalendarEvent = { id: "one", title: "Newsletter", date: "2026-12-07", time: "10:00", location: "Email", category: "weeklynewsletter", description: "Platforms: Email" };
describe("shared calendar visibility", () => {
  test("audience calendars follow the event type (a newsletter is Master only)", () => {
    expect(showInOf(base)).toEqual([]);
    expect(showInOf({ ...base, category: "deepdive" })).toEqual(["members", "aus", "nz"]);
  });
  test("no selected boxes means Master only", () => {
    const event = { ...base, showIn: [] };
    expect(visibleIn(event, "master")).toBe(true);
    for (const view of AUDIENCES) expect(visibleIn(event, view)).toBe(false);
  });
  test("ticked calendars saved on an old event no longer change where it shows", () => {
    const event: CalendarEvent = { ...base, category: "deepdive", showIn: ["members"] };
    expect(visibleIn(event, "members")).toBe(true);
    expect(visibleIn(event, "nz")).toBe(true);
    expect(visibleIn(event, "aus")).toBe(true);
    expect(visibleIn(event, "emerging")).toBe(false);
  });
  test("birthdays are Team only and never Master absences", () => {
    const event: CalendarEvent = { ...base, teamKind: "birthday" };
    expect(visibleIn(event, "team")).toBe(true);
    expect(visibleIn(event, "master")).toBe(false);
    expect(isAbsence(event)).toBe(false);
  });
  test("travel is immediately a Master absence, not a colored event", () => {
    const event: CalendarEvent = { ...base, teamKind: "travel" };
    expect(isAbsence(event)).toBe(true);
    expect(visibleIn(event, "master")).toBe(false);
  });
  test("only approved leave appears as a Master absence", () => {
    expect(isAbsence({ ...base, teamKind: "leave", leaveStatus: "pending" })).toBe(false);
    expect(isAbsence({ ...base, teamKind: "leave", leaveStatus: "declined" })).toBe(false);
    expect(isAbsence({ ...base, teamKind: "leave", leaveStatus: "approved" })).toBe(true);
  });
});
describe("team ownership", () => {
  const leave: CalendarEvent = { ...base, teamKind: "leave", ownerId: "owner" };
  test("a team member can manage only their own leave and travel", () => {
    expect(canManageTeam(leave, "owner", false, true)).toBe(true);
    expect(canManageTeam(leave, "other", false, true)).toBe(false);
    expect(canManageTeam({ ...leave, teamKind: "travel" }, "owner", false, true)).toBe(true);
  });
  test("team members cannot manage birthdays", () => expect(canManageTeam({ ...leave, teamKind: "birthday" }, "owner", false, true)).toBe(false));
  test("administrators can manage all team types", () => expect(canManageTeam({ ...leave, teamKind: "birthday" }, "other", true, true)).toBe(true));
  test("visitors cannot mutate entries", () => expect(canManageTeam(leave, undefined, false, false)).toBe(false));
  test("a signed-in non-team account cannot manage even its own leave", () => expect(canManageTeam(leave, "owner", false, false)).toBe(false));
  test("a manually assigned administrator retains access without team membership", () => expect(canManageTeam(leave, "other", true, false)).toBe(true));
  test("team members cannot edit ordinary calendar events even with their own owner ID", () => expect(canManageTeam({ ...base, ownerId: "owner" }, "owner", false, true)).toBe(false));
});
describe("team entry validation", () => {
  const input = { kind: "leave", name: "Mary Joy", start: "2026-12-07", end: "2026-12-08", note: "", location: "" };
  test("accepts an inclusive leave range", () => expect(teamEntrySchema.safeParse(input).success).toBe(true));
  test("rejects invalid or reversed dates", () => {
    expect(teamEntrySchema.safeParse({ ...input, start: "2026-02-30" }).success).toBe(false);
    expect(teamEntrySchema.safeParse({ ...input, end: "2026-12-06" }).success).toBe(false);
  });
});