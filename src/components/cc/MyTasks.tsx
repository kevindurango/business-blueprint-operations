import { ChevronDown, Layers, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { titleDate } from "@/lib/cc/checkin";
import { isOpen, late } from "@/lib/cc/compute";
import { dayDiff, fmtDate } from "@/lib/cc/dates";
import {
  bundleTasks,
  groupMyTasks,
  matchesFilter,
  matchesSearch,
  NO_PROJECT,
  recentlyDone,
  type MyFilter,
  type MyGroup,
  type MyItem,
  type MyView,
} from "@/lib/cc/my-tasks";
import type { Task } from "@/lib/cc/types";
import { Empty, Pill } from "./bits";
import { useCc } from "./context";
import { TaskList, TaskRow } from "./TaskRow";

const VIEW_KEY = "cc.myTasksView";
const VIEWS: [MyView, string][] = [
  ["due", "Due date"],
  ["status", "Status"],
  ["project", "Project"],
];

function savedView(): MyView {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    return v === "status" || v === "project" ? v : "due";
  } catch {
    return "due";
  }
}

/** A person's tasks: quick filters, search, a choice of grouping, and recently done tucked away. */
export function MyTaskList({ tasks }: { tasks: Task[] }) {
  const { m } = useCc();
  const now = m.now;
  const [view, setViewState] = useState<MyView>(savedView);
  const [filter, setFilter] = useState<MyFilter>("all");
  const [q, setQ] = useState("");
  const [showDone, setShowDone] = useState(false);
  const setView = (v: MyView) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* the choice just isn't remembered */
    }
  };

  const open = useMemo(() => tasks.filter(isOpen), [tasks]);
  const done = useMemo(() => recentlyDone(tasks, now), [tasks, now]);
  const count = (f: MyFilter) => open.filter((t) => matchesFilter(t, f, now)).length;
  const chips: { f: MyFilter; label: string; n: number; tone?: "bad" | "warn" }[] = [
    { f: "all", label: "All open", n: open.length },
    { f: "overdue", label: "Overdue", n: count("overdue"), tone: "bad" },
    { f: "week", label: "Due in the next 7 days", n: count("week"), tone: "warn" },
    { f: "in_progress", label: "In progress", n: count("in_progress") },
    { f: "blocked", label: "Blocked", n: count("blocked"), tone: "bad" },
  ];

  const shown = open.filter(
    (t) => matchesFilter(t, filter, now) && matchesSearch(t, q, m.where(t)),
  );
  const groups = groupMyTasks(
    shown,
    view,
    now,
    (t) => m.project(t.project_id)?.name ?? NO_PROJECT,
    (t) => m.isLocked(t),
  );
  const narrowed = filter !== "all" || q.trim() !== "";
  const clear = () => {
    setFilter("all");
    setQ("");
  };

  if (!tasks.length) return <Empty>Nothing assigned to you yet.</Empty>;

  return (
    <div>
      {open.length > 0 && (
        <div className="mb-4 space-y-3">
          {/* Quick filters, with how many tasks each one holds. */}
          <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
            {chips
              .filter((c) => c.f === "all" || c.n > 0 || filter === c.f)
              .map((c) => {
                const on = filter === c.f;
                return (
                  <button
                    key={c.f}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setFilter(on && c.f !== "all" ? "all" : c.f)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-medium transition",
                      on
                        ? "border-[var(--bb-navy)] bg-[var(--bb-navy)] text-white dark:border-[var(--bb-blue)] dark:bg-[var(--bb-blue)]"
                        : "border-border bg-card text-foreground hover:border-[var(--bb-blue)]",
                    )}
                  >
                    {c.label}
                    <span
                      className={cn(
                        "min-w-5 rounded-full px-1.5 text-center text-xs font-semibold tabular-nums",
                        on
                          ? "bg-white/20 text-white"
                          : c.tone === "bad" && c.n
                            ? "bg-[var(--bb-orange-deep)] text-white"
                            : c.tone === "warn" && c.n
                              ? "cc-tone-warn"
                              : "bg-muted text-muted-foreground",
                      )}
                    >
                      {c.n}
                    </span>
                  </button>
                );
              })}
          </div>
          {/* Search and grouping. */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Find a task or project"
                aria-label="Find a task"
                className="h-9 w-full rounded-full border border-border bg-background pr-9 pl-9 text-sm outline-none focus-visible:border-[var(--bb-blue)] focus-visible:ring-2 focus-visible:ring-[var(--bb-blue)]/25 [&::-webkit-search-cancel-button]:hidden"
              />
              {q && (
                <button
                  type="button"
                  onClick={() => setQ("")}
                  aria-label="Clear the search"
                  className="absolute top-1/2 right-2 flex size-6 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
                >
                  <X className="size-3.5" aria-hidden />
                </button>
              )}
            </div>
            <div className="flex items-center gap-2 text-sm">
              <span className="shrink-0 text-muted-foreground" id="my-group-by">
                Group by
              </span>
              <div
                className="inline-flex rounded-full bg-muted p-0.5"
                role="group"
                aria-labelledby="my-group-by"
              >
                {VIEWS.map(([v, label]) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={view === v}
                    onClick={() => setView(v)}
                    className={cn(
                      "rounded-full px-3 py-1 font-medium transition",
                      view === v
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {open.length === 0 ? (
        <p className="py-2 text-sm text-muted-foreground">All caught up: nothing open right now.</p>
      ) : groups.length ? (
        <MyGroups groups={groups} />
      ) : (
        <div className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
          No tasks match{q.trim() ? ` "${q.trim()}"` : ""}.{" "}
          {narrowed && (
            <Button size="sm" variant="link" className="h-auto p-0" onClick={clear}>
              Show all my tasks
            </Button>
          )}
        </div>
      )}

      {done.length > 0 && (
        <div className="mt-5">
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={showDone}
            onClick={() => setShowDone(!showDone)}
          >
            {showDone ? "Hide" : "Show"} {done.length} done in the last 2 weeks
          </Button>
          {showDone && (
            <div className="mt-2">
              <TaskList tasks={done} className="cc-card-list" compact />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const LIMIT = 6;

/** Each group is its own card: a heading that folds it away, and "Show more" at the foot. */
function MyGroups({ groups }: { groups: MyGroup[] }) {
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  const [full, setFull] = useState<Record<string, boolean>>({});
  return (
    <div className="space-y-4">
      {groups.map((g) => {
        const isFolded = folded[g.label] ?? !!g.folded;
        // The same task for several sessions is one row.
        const items = bundleTasks(g.tasks);
        const all = full[g.label] || items.length <= LIMIT + 1;
        const rows = all ? items : items.slice(0, LIMIT);
        const id = `my-group-${g.label.replace(/\W+/g, "-").toLowerCase()}`;
        return (
          <div key={g.label}>
            <button
              type="button"
              aria-expanded={!isFolded}
              aria-controls={id}
              onClick={() => setFolded((x) => ({ ...x, [g.label]: !isFolded }))}
              className="group/h mb-2 flex w-full items-center gap-2 rounded-lg py-1 text-left"
            >
              <span
                aria-hidden
                className={cn(
                  "size-2.5 shrink-0 rounded-full",
                  g.tone === "bad"
                    ? "bg-[var(--bb-orange-deep)]"
                    : g.tone === "warn"
                      ? "bg-[var(--bb-orange-light)]"
                      : g.tone === "muted"
                        ? "bg-muted-foreground/40"
                        : "bg-[var(--bb-blue)]",
                )}
              />
              <span
                className={cn(
                  "min-w-0 truncate text-sm font-semibold",
                  g.tone === "bad"
                    ? "text-[var(--bb-bad-ink)]"
                    : g.tone === "muted"
                      ? "text-muted-foreground"
                      : "text-foreground",
                )}
              >
                {g.label}
              </span>
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold tabular-nums text-muted-foreground">
                {g.tasks.length}
              </span>
              <span aria-hidden className="h-px flex-1 bg-border" />
              {isFolded && g.tone === "muted" && (
                <span className="shrink-0 text-xs text-muted-foreground">Show</span>
              )}
              <ChevronDown
                aria-hidden
                className={cn(
                  "size-4 shrink-0 text-muted-foreground transition-transform group-hover/h:text-foreground",
                  isFolded && "-rotate-90",
                )}
              />
              <span className="sr-only">{isFolded ? "Show" : "Hide"} this group</span>
            </button>
            {!isFolded && (
              <div id={id} className="overflow-hidden rounded-xl border border-border bg-card">
                <ul className="cc-tasklist cc-card-list divide-y divide-border">
                  {rows.map((it) =>
                    it.tasks.length === 1 ? (
                      <TaskRow key={it.key} t={it.tasks[0]} compact />
                    ) : (
                      <BundleRow key={it.key} item={it} />
                    ),
                  )}
                </ul>
                {items.length > rows.length || full[g.label] ? (
                  <button
                    type="button"
                    onClick={() => setFull((x) => ({ ...x, [g.label]: !full[g.label] }))}
                    className="w-full border-t border-border px-4 py-2.5 text-left text-sm font-medium text-[var(--bb-blue)] hover:bg-muted/40"
                  >
                    {full[g.label] ? "Show fewer" : `Show ${items.length - rows.length} more`}
                  </button>
                ) : null}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** The same task repeated for several sessions: one row with the dates, opening to each task. */
function BundleRow({ item }: { item: MyItem }) {
  const { m } = useCc();
  const [open, setOpen] = useState(false);
  const ts = item.tasks;
  const first = ts[0];
  const lateCount = ts.filter(late).length;
  const worst = Math.min(...ts.map((t) => dayDiff(t.due) ?? 0));
  const dates = ts.map((t) => titleDate(t.title) ?? (t.due ? fmtDate(t.due) : "no date"));
  const id = `bundle-${first.id}`;
  return (
    <li
      className={cn(
        "bg-card",
        lateCount > 0 && !open && "border-l-4 border-l-[var(--bb-orange-deep)]",
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/30"
      >
        <span
          aria-hidden
          className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md bg-[var(--bb-blue)]/10 text-[var(--bb-blue)]"
        >
          <Layers className="size-3.5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-medium leading-snug">{item.title}</span>
          <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Pill className="cc-tone-info">{ts.length} sessions</Pill>
            {lateCount > 0 && (
              <Pill className="cc-tone-solid-bad font-bold">
                {lateCount === ts.length ? "All" : lateCount} late
                {worst < 0 ? ` · up to ${-worst === 1 ? "1 day" : `${-worst} days`}` : ""}
              </Pill>
            )}
            <span className="text-xs text-muted-foreground">
              {dates.join(" · ")} · {m.where(first)}
            </span>
          </span>
        </span>
        <span className="mt-0.5 flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground">
          <span className="hidden sm:inline">{open ? "Hide" : "Open"} each</span>
          <ChevronDown
            aria-hidden
            className={cn("size-4 transition-transform", open && "rotate-180")}
          />
        </span>
      </button>
      {open && (
        <div id={id} className="border-t border-border bg-muted/20 pl-6">
          <TaskList tasks={ts} className="cc-card-list rounded-none border-0 border-l" compact />
        </div>
      )}
    </li>
  );
}
