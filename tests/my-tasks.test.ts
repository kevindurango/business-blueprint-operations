import { describe, expect, test } from "bun:test";
import { checkinTitle, titleDate } from "../src/lib/cc/checkin";
import {
  bundleTasks,
  dueBucket,
  groupMyTasks,
  matchesFilter,
  matchesSearch,
  NO_PROJECT,
  recentlyDone,
  WAITING,
} from "../src/lib/cc/my-tasks";
import type { Task } from "../src/lib/cc/types";

const NOW = "2026-12-21";
const task = (o: Partial<Task>): Task =>
  ({
    id: o.title ?? "x",
    title: "x",
    status: "not_started",
    priority: "normal",
    due: null,
    project_id: null,
    completed_at: null,
    ...o,
  }) as Task;

describe("my tasks", () => {
  test("due buckets", () => {
    expect(dueBucket(task({ due: "2026-12-20" }), NOW)).toBe("overdue");
    expect(dueBucket(task({ due: NOW }), NOW)).toBe("today");
    expect(dueBucket(task({ due: "2026-12-28" }), NOW)).toBe("week");
    expect(dueBucket(task({ due: "2026-12-29" }), NOW)).toBe("later");
    expect(dueBucket(task({}), NOW)).toBe("none");
  });

  test("filters", () => {
    const t = task({ due: "2026-12-23", status: "in_progress" });
    expect(matchesFilter(t, "week", NOW)).toBe(true);
    expect(matchesFilter(t, "overdue", NOW)).toBe(false);
    expect(matchesFilter(t, "in_progress", NOW)).toBe(true);
    expect(matchesFilter(t, "blocked", NOW)).toBe(false);
    // Overdue work has its own filter, so it isn't counted as coming up.
    expect(matchesFilter(task({ due: "2026-12-01" }), "week", NOW)).toBe(false);
  });

  test("search matches every word in the title or project", () => {
    const t = task({ title: "Zoom prep" });
    expect(matchesSearch(t, "zoom balesin", "BALESIN Fast Track")).toBe(true);
    expect(matchesSearch(t, "zoom webinar", "BALESIN Fast Track")).toBe(false);
    expect(matchesSearch(t, "  ", "")).toBe(true);
  });

  test("grouped by due date, earliest first, empty groups dropped", () => {
    const ts = [
      task({ title: "later", due: "2027-02-01" }),
      task({ title: "late2", due: "2026-12-18" }),
      task({ title: "late1", due: "2026-12-10" }),
      task({ title: "none" }),
    ];
    const g = groupMyTasks(ts, "due", NOW, () => NO_PROJECT);
    expect(g.map((x) => x.label)).toEqual(["Overdue", "Later", "No due date"]);
    expect(g[0].tasks.map((t) => t.title)).toEqual(["late1", "late2"]);
    expect(g[0].tone).toBe("bad");
  });

  test("grouped by project: most pressing first, day-to-day last", () => {
    const ts = [
      task({ title: "a", project_id: "A", due: "2027-01-10" }),
      task({ title: "d", due: "2026-12-01" }),
      task({ title: "b", project_id: "B", due: "2026-12-22" }),
    ];
    const g = groupMyTasks(ts, "project", NOW, (t) => t.project_id ?? NO_PROJECT);
    expect(g.map((x) => x.label)).toEqual(["B", "A", NO_PROJECT]);
    expect(g[2].tone).toBe("bad");
  });

  test("tasks waiting on someone else get their own folded group at the end", () => {
    const ts = [
      task({ title: "waits", due: "2026-12-10" }),
      task({ title: "free", due: "2026-12-15" }),
    ];
    const g = groupMyTasks(
      ts,
      "due",
      NOW,
      () => NO_PROJECT,
      (t) => t.title === "waits",
    );
    expect(g.map((x) => x.label)).toEqual(["Overdue", WAITING]);
    expect(g[0].tasks.map((t) => t.title)).toEqual(["free"]);
    expect(g[1].folded).toBe(true);
  });

  test("the same task for several sessions becomes one item", () => {
    const items = bundleTasks([
      task({
        id: "1",
        title: "Set up the A-Team event in Ontraport · Mon, 4 Jan",
        project_id: "A",
      }),
      task({ id: "2", title: "Promo SMS", project_id: "A" }),
      task({
        id: "3",
        title: "Set up the A-Team event in Ontraport · Tue, 5 Jan",
        project_id: "A",
      }),
      // Same wording in another project stays separate.
      task({
        id: "4",
        title: "Set up the A-Team event in Ontraport · Thu, 7 Jan",
        project_id: "B",
      }),
    ]);
    expect(items.map((i) => [i.title, i.tasks.map((t) => t.id)])).toEqual([
      ["Set up the A-Team event in Ontraport", ["1", "3"]],
      ["Promo SMS", ["2"]],
      ["Set up the A-Team event in Ontraport", ["4"]],
    ]);
  });

  test("the same task for two people stays as two rows", () => {
    const items = bundleTasks([
      task({ id: "1", title: "Daily inbox zero", person_id: "trisha" }),
      task({ id: "2", title: "Daily inbox zero", person_id: "lyn" }),
      task({ id: "3", title: "Daily inbox zero", person_id: "trisha" }),
    ]);
    expect(items.map((i) => i.tasks.map((t) => t.id))).toEqual([["1", "3"], ["2"]]);
  });

  test("the date a title ends with", () => {
    expect(titleDate("Zoom prep · Wed, 16 Dec")).toBe("Wed, 16 Dec");
    expect(titleDate("Promo email: 2 weeks")).toBeNull();
    expect(titleDate("Weekly Newsletter: graphics · for Mon 21 Dec")).toBe("Mon 21 Dec");
    expect(checkinTitle("Weekly Newsletter: graphics · for Mon 21 Dec")).toBe(
      "Weekly Newsletter: graphics",
    );
  });

  test("grouped by status", () => {
    const g = groupMyTasks(
      [task({ title: "t" }), task({ title: "b", status: "blocked" })],
      "status",
      NOW,
      () => NO_PROJECT,
    );
    expect(g.map((x) => x.label)).toEqual(["Blocked", "To do"]);
  });

  test("recently done: last 2 weeks, newest first", () => {
    const d = recentlyDone(
      [
        task({ title: "old", status: "done", completed_at: "2026-11-01" }),
        task({ title: "a", status: "done", completed_at: "2026-12-15" }),
        task({ title: "b", status: "done", completed_at: "2026-12-20" }),
        task({ title: "open" }),
      ],
      NOW,
    );
    expect(d.map((t) => t.title)).toEqual(["b", "a"]);
  });
});
