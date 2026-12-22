import { checkinTitle } from "./checkin";
import { dayDiff } from "./dates";
import type { Task } from "./types";

/** How "My tasks" is grouped. */
export type MyView = "due" | "status" | "project";
/** The quick filters above the list. */
export type MyFilter = "all" | "overdue" | "week" | "in_progress" | "blocked";

export type MyGroup = {
  label: string;
  tone?: "bad" | "warn" | "muted";
  tasks: Task[];
  /** Starts folded away. */
  folded?: boolean;
};

export const WAITING = "Waiting on others";

const RANK = { critical: 0, high: 1, normal: 2, low: 3 } as const;

/** Earliest date first, then the most important; tasks without a date last. */
export const byDue = (a: Task, b: Task) =>
  (a.due ?? "9999").localeCompare(b.due ?? "9999") ||
  RANK[a.priority] - RANK[b.priority] ||
  a.title.localeCompare(b.title);

export type DueBucket = "overdue" | "today" | "week" | "later" | "none";

/** Where an open task's due date falls: overdue, today, the next 7 days, later, or no date. */
export function dueBucket(t: Task, now: string): DueBucket {
  const n = dayDiff(t.due, now);
  if (n === null) return "none";
  if (n < 0) return "overdue";
  if (n === 0) return "today";
  if (n <= 7) return "week";
  return "later";
}

export function matchesFilter(t: Task, f: MyFilter, now: string): boolean {
  if (f === "all") return true;
  if (f === "in_progress" || f === "blocked") return t.status === f;
  const b = dueBucket(t, now);
  return f === "overdue" ? b === "overdue" : b === "today" || b === "week";
}

/** Every word typed must appear in the title or where the task belongs (any order, any case). */
export function matchesSearch(t: Task, q: string, where: string): boolean {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = `${t.title} ${where}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** Open tasks in groups for the chosen view. Empty groups are dropped. */
export function groupMyTasks(
  open: Task[],
  view: MyView,
  now: string,
  projectName: (t: Task) => string,
  /** Waiting on someone else: shown after the work that can be done now. */
  isLocked: (t: Task) => boolean = () => false,
): MyGroup[] {
  // Tasks waiting on someone else get their own group at the end, folded away.
  const waiting = open.filter(isLocked).sort(byDue);
  const sorted = open.filter((t) => !isLocked(t)).sort(byDue);
  let groups: MyGroup[];
  if (view === "status") {
    groups = [
      { label: "Blocked", tone: "bad", tasks: sorted.filter((t) => t.status === "blocked") },
      { label: "In progress", tasks: sorted.filter((t) => t.status === "in_progress") },
      { label: "To do", tasks: sorted.filter((t) => t.status === "not_started") },
    ];
  } else if (view === "project") {
    const map = new Map<string, Task[]>();
    for (const t of sorted) {
      const k = projectName(t);
      const list = map.get(k);
      if (list) list.push(t);
      else map.set(k, [t]);
    }
    // The project with the most pressing task first; day-to-day work last.
    groups = [...map.entries()]
      .sort(
        ([a, x], [b, y]) =>
          Number(a === NO_PROJECT) - Number(b === NO_PROJECT) || byDue(x[0], y[0]),
      )
      .map(([label, tasks]) => ({
        label,
        tone: tasks.some((t) => dueBucket(t, now) === "overdue") ? "bad" : undefined,
        tasks,
      }));
  } else {
    const pick = (b: DueBucket) => sorted.filter((t) => dueBucket(t, now) === b);
    groups = [
      { label: "Overdue", tone: "bad", tasks: pick("overdue") },
      { label: "Today", tone: "warn", tasks: pick("today") },
      { label: "Next 7 days", tasks: pick("week") },
      { label: "Later", tasks: pick("later") },
      { label: "No due date", tasks: pick("none") },
    ];
  }
  groups.push({ label: WAITING, tone: "muted", tasks: waiting, folded: true });
  return groups.filter((g) => g.tasks.length);
}

/** One row in a group: a single task, or the same task repeated for several sessions. */
export type MyItem = { key: string; title: string; tasks: Task[] };

/** Joins tasks that are the same work for different dates (same person, wording and project). Order kept. */
export function bundleTasks(tasks: Task[]): MyItem[] {
  const items: MyItem[] = [];
  const byKey = new Map<string, MyItem>();
  for (const t of tasks) {
    const title = checkinTitle(t.title) || t.title;
    const key = `${t.person_id ?? ""}|${t.project_id ?? ""}|${title.toLowerCase()}`;
    const found = byKey.get(key);
    if (found) found.tasks.push(t);
    else {
      const item = { key, title, tasks: [t] };
      byKey.set(key, item);
      items.push(item);
    }
  }
  return items;
}

export const NO_PROJECT = "Day-to-day (no project)";

/** Done within the last `days` days, newest first. */
export function recentlyDone(tasks: Task[], now: string, days = 14): Task[] {
  return tasks
    .filter((t) => t.status === "done" && (dayDiff(t.completed_at, now) ?? -999) >= -days)
    .sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? ""));
}
