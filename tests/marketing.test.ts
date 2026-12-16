import { describe, expect, test } from "bun:test";
import { isOverdue, monthGrid, shiftMonth, weekOf } from "../src/components/marketing/parts";
import type { MkContent } from "../src/lib/marketing/data";

const piece = (p: Partial<MkContent>) =>
  ({ status: "in_production", due_date: null, publish_date: null, ...p }) as MkContent;

describe("Marketing calendar dates", () => {
  test("month grid: Monday-first full weeks covering the month", () => {
    const g = monthGrid("2027-02");
    expect(g[0]).toBe("2027-02-01"); // 1 Feb 2027 is a Monday
    expect(g.length % 7).toBe(0);
    expect(g).toContain("2027-02-28");
    expect(monthGrid("2026-12")[0]).toBe("2026-11-30");
  });
  test("week and month stepping", () => {
    expect(weekOf("2027-01-22")).toEqual([
      "2027-01-18",
      "2027-01-19",
      "2027-01-20",
      "2027-01-21",
      "2027-01-22",
      "2027-01-23",
      "2027-01-24",
    ]);
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
  });
});

describe("Overdue", () => {
  const now = "2027-01-20";
  test("past its due date and not yet approved", () => {
    expect(isOverdue(piece({ due_date: "2027-01-19" }), now)).toBe(true);
    expect(isOverdue(piece({ due_date: "2027-01-19", status: "approved" }), now)).toBe(false);
  });
  test("past its publish date and not published", () => {
    expect(isOverdue(piece({ status: "scheduled", publish_date: "2027-01-18" }), now)).toBe(true);
    expect(isOverdue(piece({ status: "published", publish_date: "2027-01-18" }), now)).toBe(false);
  });
  test("never for archived content, or dates still to come", () => {
    expect(isOverdue(piece({ status: "archived", due_date: "2027-01-01" }), now)).toBe(false);
    expect(isOverdue(piece({ due_date: "2027-01-25", publish_date: "2027-01-30" }), now)).toBe(
      false,
    );
  });
});
