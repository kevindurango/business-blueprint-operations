import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { dayDiff, fmtDate, fmtTime, plural } from "@/lib/cc/dates";
import {
  firstName,
  HEAVY_LOAD,
  isOpen,
  late,
  LIGHT_LOAD,
  LOAD_DAYS,
  order,
  type Model,
} from "@/lib/cc/compute";
import * as act from "@/lib/cc/data";
import { PRIORITIES, PRIORITY_LABEL, type Task } from "@/lib/cc/types";
import {
  Avatar,
  Card,
  Empty,
  LOAD_BAR,
  LOAD_CLASS,
  Label,
  Section,
  StatusBar,
  fieldClass,
  compactFieldClass,
} from "./bits";
import { HeroKpi, PageHero } from "./Hero";
import { RepeatField } from "./Recurring";
import { saveRecurring, type Cadence } from "@/lib/cc/recurring";
import { useCc, useRun } from "./context";
import { TaskGroups, TaskList } from "./TaskRow";
import { StartHere } from "./StartHere";

// ---------------- Team overview ----------------

const greeting = () => {
  const h = Number(
    new Intl.DateTimeFormat("en-AU", {
      hour: "numeric",
      hour12: false,
      timeZone: "Asia/Manila",
    }).format(new Date()),
  );
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};

export function Overview() {
  const { m, go, actor } = useCc();
  const run = useRun();
  const open = m.tasks.filter((t) => isOpen(t) && !m.isScheduled(t));
  const sched = m.scheduledTasks();
  const startingThisWeek = m.startingWithin(7);
  const blocked = open.filter((t) => t.status === "blocked");
  const overdue = open.filter((t) => late(t) && !t.needs_confirmation);
  const toConfirm = open.filter((t) => late(t) && t.needs_confirmation);
  const within2 = (t: Task) => {
    const n = dayDiff(t.due);
    return n !== null && n >= 0 && n <= 2;
  };
  const soon = open.filter(within2);
  const doneWk = m.tasks.filter(
    (t) => t.status === "done" && (dayDiff(t.completed_at) ?? -999) >= -7,
  );
  const attention = [
    ...blocked,
    ...overdue.filter((t) => t.status !== "blocked"),
    ...toConfirm.filter((t) => t.status !== "blocked"),
    ...soon.filter((t) => !late(t) && t.status !== "blocked"),
  ];
  const newTasks = m.tasks.filter(
    (t) => t.source === "team" && (dayDiff(t.created_at) ?? -999) >= -7,
  );
  const withTasks = m.people
    .filter((p) => m.tasksOf(p.id).length)
    .sort((a, b) => m.stats(b.id).load - m.stats(a.id).load || a.name.localeCompare(b.name));
  const noTasks = m.people.filter((p) => !m.tasksOf(p.id).length);
  const myId = m.data.myPersonId;
  const waiting = myId ? m.tasksOf(myId).filter((t) => isOpen(t) && t.follow_up) : [];
  const waitingBy = new Map<string, Task[]>();
  for (const t of waiting)
    waitingBy.set(t.follow_up!.personId, [...(waitingBy.get(t.follow_up!.personId) ?? []), t]);
  const nextActivation = sched.length ? m.activation(sched[0])!.date : null;

  return (
    <div>
      <PageHero
        compact={false}
        eyebrow={fmtDate(m.now)}
        title={
          <>
            {greeting()},{" "}
            <span className="bb-script text-[1.15em]">
              {firstName(m.person(m.data.myPersonId)) || "team"}
            </span>
          </>
        }
        sub={
          <>
            {attention.length
              ? `${plural(attention.length, "task")} need${attention.length === 1 ? "s" : ""} a look today.`
              : "Nothing blocked, overdue or due in the next two days."}
            {sched.length > 0 && (
              <>
                {" "}
                {startingThisWeek.length
                  ? `${plural(startingThisWeek.length, "task")} start${startingThisWeek.length === 1 ? "s" : ""} this week · `
                  : "Nothing new starts this week · "}
                <button
                  type="button"
                  className="font-semibold text-white underline-offset-2 hover:underline"
                  onClick={() => go({ tab: "future" })}
                >
                  Coming up →
                </button>
              </>
            )}
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none">
          <HeroKpi label="Open tasks" value={open.length} />
          <HeroKpi label="Overdue" value={overdue.length} tone="bad" />
          {toConfirm.length > 0 && <HeroKpi label="To confirm" value={toConfirm.length} />}
          <HeroKpi label="Blocked" value={blocked.length} tone="bad" />
          <HeroKpi label="Due in the next 2 days" value={soon.length} />
          <HeroKpi label="Done in the last 7 days" value={doneWk.length} />
        </div>
      </PageHero>

      <StartHere attention={attention.length} />

      {/* 1. What needs doing today */}
      <Section
        id="cc-attention"
        title="Needs your attention"
        count={attention.length}
        description="Blocked first, then overdue, then past their date, then due in the next two days."
        accent="bad"
      >
        <TaskGroups
          showPerson
          compact
          bundle
          empty="Nothing blocked, overdue or due in the next two days."
          groups={[
            { label: "Blocked", tone: "bad", tasks: blocked },
            {
              label: "Overdue",
              tone: "bad",
              tasks: overdue.filter((t) => t.status !== "blocked" && !m.isLocked(t)),
            },
            {
              label: "Past their date · needs confirmation",
              tone: "warn",
              tasks: toConfirm.filter((t) => t.status !== "blocked"),
            },
            {
              label: "Due in the next 2 days",
              tasks: soon.filter((t) => !late(t) && t.status !== "blocked"),
            },
            {
              // Late only because an earlier step isn't done: the earlier step is listed above.
              label: "Overdue, waiting on an earlier step",
              tone: "muted",
              folded: true,
              tasks: overdue.filter((t) => t.status !== "blocked" && m.isLocked(t)),
            },
          ]}
        />
      </Section>

      {/* Everything else */}
      {newTasks.length > 0 && (
        <Section
          title="New from the team"
          count={newTasks.length}
          description="Tasks team members added for themselves in the last 7 days."
        >
          <TaskList tasks={newTasks} showPerson />
        </Section>
      )}

      <Section title="Everyone">
        <div className="mb-3 flex flex-wrap gap-3 text-xs text-muted-foreground">
          <Legend cls="bg-slate-300" label="Not started" />
          <Legend cls="bg-sky-500" label="In progress" />
          <Legend cls="bg-red-500" label="Blocked" />
          <Legend cls="bg-emerald-500" label="Done" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {withTasks.map((p) => {
            const s = m.stats(p.id);
            const [label, tone] = m.loadLabel(s.load);
            const focus = m.focusFor(p.id).items[0];
            const next = s.all
              .filter((t) => isOpen(t) && t.due)
              .sort((a, b) => a.due!.localeCompare(b.due!))[0];
            return (
              <Card key={p.id} onClick={() => go({ tab: "people", personId: p.id })}>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Avatar name={p.name} size={32} />
                    <div className="min-w-0">
                      <div className="font-semibold">{p.name}</div>
                      <div className="text-xs text-muted-foreground">{p.role_title}</div>
                    </div>
                  </div>
                  <span className={cn("text-xs font-semibold", LOAD_CLASS[tone])}>{label}</span>
                </div>
                <div className="mt-3">
                  <StatusBar
                    c={{
                      done: s.all.length - s.open,
                      in_progress: s.ip,
                      blocked: s.bl,
                      not_started: s.ns,
                      total: s.all.length,
                    }}
                  />
                </div>
                <div className="mt-2 text-xs text-muted-foreground">
                  {s.open} open · {s.ns} not started · {s.ip} in progress · {s.bl} blocked ·{" "}
                  {s.all.length - s.open} done
                  {s.overdue.length > 0 && (
                    <span className="font-semibold text-[var(--bb-bad-ink)]">
                      {" "}
                      · {overdueText(s.overdue)}
                    </span>
                  )}
                </div>
                {focus && (
                  <div className="mt-2 text-xs">
                    <span className="text-muted-foreground">Top focus:</span> {focus.title}
                  </div>
                )}
                {next && (
                  <div className="mt-1 text-xs">
                    <span className="text-muted-foreground">Next due:</span> {m.dueText(next)}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
        {noTasks.length > 0 && (
          <p className="mt-3 text-sm text-muted-foreground">
            No tasks recorded yet ({noTasks.length}):{" "}
            {noTasks.map((p, i) => (
              <span key={p.id}>
                <button
                  type="button"
                  className="underline underline-offset-2"
                  onClick={() => go({ tab: "people", personId: p.id })}
                >
                  {p.name}
                </button>
                {i < noTasks.length - 1 ? ", " : ""}
              </span>
            ))}
            . Their work isn't captured here yet, so this doesn't mean they have capacity.
          </p>
        )}
      </Section>

      {waitingBy.size > 0 && (
        <Section title="You're waiting on">
          <div className="grid gap-3 sm:grid-cols-2">
            {[...waitingBy].map(([pid, ts]) => (
              <Card key={pid}>
                <div className="font-semibold">{m.person(pid)?.name ?? "Someone"}</div>
                <ul className="mt-1 list-disc pl-5 text-sm">
                  {ts.map((t) => (
                    <li key={t.id}>
                      {t.title} ({t.follow_up!.kind === "decision" ? "decision" : "action"})
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
        </Section>
      )}

      {m.data.removed.length > 0 && (
        <details className="mt-8">
          <summary className="cursor-pointer font-display text-lg font-semibold">
            Removed tasks ({m.data.removed.filter((t) => !t.restricted || actor.isAdmin).length})
          </summary>
          <ul className="mt-3 divide-y divide-border rounded-xl border border-border bg-card">
            {m.data.removed.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                <div>
                  <div>{t.title}</div>
                  <div className="text-xs text-muted-foreground">
                    {m.person(t.person_id)?.name ?? "Unassigned"} · removed by{" "}
                    {t.removed_by || "someone"} · {fmtTime(t.removed_at)}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    void run(() => act.restoreTask(actor, t), `Restored: ${t.title.slice(0, 60)}`)
                  }
                >
                  Restore
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

const Legend = ({ cls, label }: { cls: string; label: string }) => (
  <span className="flex items-center gap-1">
    <span className={cn("h-2 w-2 rounded-full", cls)} />
    {label}
  </span>
);

// ---------------- People ----------------

/** "1 overdue · 3 to confirm": past dates that only need confirming are counted separately. */
const overdueText = (list: { needs_confirmation: boolean }[]) => {
  const c = list.filter((t) => t.needs_confirmation).length;
  const o = list.length - c;
  return [o ? `${o} overdue` : "", c ? `${c} to confirm` : ""].filter(Boolean).join(" · ");
};

function PersonSummary({
  s,
  label,
}: {
  s: ReturnType<Model["stats"]>;
  label: ReturnType<Model["loadLabel"]>;
}) {
  const toConfirm = s.overdue.filter((t) => t.needs_confirmation).length;
  const overdue = s.overdue.length - toConfirm;
  const part = (n: number, text: string, cls?: string) => (
    <span
      className={cn(
        n === 0 ? "text-muted-foreground/70" : (cls ?? "font-semibold text-foreground"),
      )}
    >
      {n} {text}
    </span>
  );
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        {part(s.open, "open")}
        {part(overdue, "overdue", "font-bold text-[var(--bb-bad-ink)]")}
        {toConfirm > 0 && part(toConfirm, "to confirm", "font-semibold text-[var(--bb-warn-ink)]")}
        {part(s.bl, "blocked", "font-bold text-[var(--bb-bad-ink)]")}
        {part(s.ip, "in progress")}
        {part(s.week.length, "due in 7 days")}
        {part(s.done14, "done in the last 14 days", "font-semibold text-[var(--bb-good-ink)]")}
        <span className={cn("ml-auto text-xs font-semibold", LOAD_CLASS[label[1]])}>
          {label[0]}
        </span>
      </div>
      <div className="mt-3">
        <StatusBar
          c={{
            done: s.all.length - s.open,
            in_progress: s.ip,
            blocked: s.bl,
            not_started: s.ns,
            total: s.all.length,
          }}
        />
      </div>
    </div>
  );
}

export function PeopleView() {
  const { m, nav, go } = useCc();
  const def = m.people.find((p) => m.tasksOf(p.id).length) ?? m.people[0];
  const p = m.person(nav.personId) ?? def;
  if (!p) return <Empty>No one is on the team list yet. Add people under Team list.</Empty>;
  const s = m.stats(p.id);
  const byStatus = (st: Task["status"]) => s.all.filter((t) => t.status === st).sort(order);
  const done14 = s.all
    .filter((t) => t.status === "done" && (dayDiff(t.completed_at) ?? -999) >= -14)
    .sort(order);
  const mss = m.milestonesOf(p.id);
  const leads = m.projects.filter((pr) => pr.lead_id === p.id);
  const focus = m.focusFor(p.id);
  // Sections with nothing in them are listed on one line instead of each taking a block.
  const emptyParts = [
    !byStatus("in_progress").length && "in progress",
    !byStatus("not_started").length && "not started",
    !done14.length && "done in the last 14 days",
    !mss.length && "milestones",
    !leads.length && "projects they lead",
  ].filter((x): x is string => !!x);

  return (
    <div className="grid gap-6 lg:grid-cols-[260px_1fr] [&>*]:min-w-0">
      <nav aria-label="People">
        <select
          className={cn(fieldClass, "lg:hidden")}
          value={p.id}
          onChange={(e) => go({ personId: e.target.value })}
          aria-label="Person"
        >
          {m.people.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name} ({m.stats(x.id).open} open)
            </option>
          ))}
        </select>
        <ul className="hidden max-h-[75vh] space-y-1 overflow-auto rounded-2xl bg-card p-2 shadow-[0_10px_30px_rgba(0,37,76,0.08)] lg:block">
          {m.people.map((x) => {
            const xs = m.stats(x.id);
            const [, tone] = m.loadLabel(xs.load);
            return (
              <li key={x.id}>
                <button
                  type="button"
                  onClick={() => go({ personId: x.id })}
                  className={cn(
                    "w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-muted",
                    x.id === p.id && "bg-muted",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2 font-medium">
                      <Avatar name={x.name} size={22} />
                      <span className="truncate">{x.name}</span>
                    </span>
                    <span className={cn("text-xs font-semibold", LOAD_CLASS[tone])}>{xs.open}</span>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {xs.open
                      ? `${xs.open} open · ${xs.bl} blocked · ${overdueText(xs.overdue)}`
                      : "No open tasks"}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
      <div>
        <PageHero
          compact
          eyebrow={p.role_title || "Person"}
          title={p.name}
          action={
            <button
              type="button"
              onClick={() => go({ mode: "team", previewId: p.id, teamTab: "mine" })}
              className="inline-flex h-9 items-center rounded-full bg-white px-4 text-sm font-semibold text-[var(--bb-navy)] hover:bg-white/90"
            >
              See {firstName(p)}'s worklist as they see it →
            </button>
          }
        />
        {/* One line instead of a row of boxes: what needs a look is coloured, the rest stays quiet. */}
        <Card>
          <div className="flex items-center gap-3">
            <Avatar name={p.name} size={40} />
            <div className="min-w-0 flex-1">
              <PersonSummary s={s} label={m.loadLabel(s.load)} />
            </div>
          </div>
        </Card>
        <Section title="Today's focus">
          {focus.items.length ? (
            <ol className="list-decimal space-y-1 pl-5 text-sm">
              {focus.items.map((t) => (
                <li key={t.id}>{t.title}</li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing to focus on.</p>
          )}
          <p className="mt-1 text-xs text-muted-foreground">
            {focus.chosen && Array.isArray(focus.chosen.ids)
              ? `Set by ${focus.chosen.by_label} at ${fmtTime(focus.chosen.at)}`
              : `Suggested from priority, due dates and status. Not yet confirmed by ${firstName(p)}.`}
          </p>
        </Section>
        {byStatus("blocked").length > 0 && (
          <Section title="Blocked" count={byStatus("blocked").length}>
            <TaskList tasks={byStatus("blocked")} compact bundle />
          </Section>
        )}
        {byStatus("in_progress").length > 0 && (
          <Section title="In progress" count={byStatus("in_progress").length}>
            <TaskList tasks={byStatus("in_progress")} compact bundle />
          </Section>
        )}
        {byStatus("not_started").length > 0 && (
          <Section title="Not started" count={byStatus("not_started").length}>
            <TaskList tasks={byStatus("not_started")} compact bundle />
          </Section>
        )}
        {done14.length > 0 && (
          <Section title="Done in the last 14 days" count={done14.length}>
            <TaskList tasks={done14} compact />
          </Section>
        )}
        {mss.length > 0 && (
          <Section title="Milestones" count={mss.length}>
            <ul className="space-y-2">
              {mss.map((ms) => (
                <li key={ms.id} className="rounded-xl border border-border bg-card p-3 text-sm">
                  <span className="font-medium">{ms.name}</span> · {m.project(ms.project_id)?.name}
                  {ms.due && ` · due ${fmtDate(ms.due)}`}
                </li>
              ))}
            </ul>
          </Section>
        )}
        {leads.length > 0 && (
          <Section title="Projects they lead" count={leads.length}>
            <ul className="space-y-1 text-sm">
              {leads.map((pr) => (
                <li key={pr.id}>
                  <button
                    type="button"
                    className="underline underline-offset-2"
                    onClick={() => go({ tab: "projects", projectId: pr.id })}
                  >
                    {pr.name}
                  </button>
                  {pr.goal && ` · ${pr.goal}`}
                </li>
              ))}
            </ul>
          </Section>
        )}
        {emptyParts.length > 0 && (
          <p className="mt-10 border-t border-border pt-4 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">Nothing yet:</span>{" "}
            {emptyParts.join(" · ")}
          </p>
        )}
      </div>
    </div>
  );
}

// ---------------- Future work ----------------

/** Home › Coming up: tasks that already exist and join people's worklists on their start date, grouped by that
 *  date. A project's several tasks on the same date show as one line (click to see them). */
export function FutureWork() {
  const { m } = useCc();
  const [who, setWho] = useState("");
  const [shown, setShown] = useState(10);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const all = m.scheduledTasks();
  const list = who ? all.filter((t) => t.person_id === who) : all;
  const groups = new Map<string, Task[]>();
  for (const t of list) {
    const d = m.activation(t)!.date;
    groups.set(d, [...(groups.get(d) ?? []), t]);
  }
  const dates = [...groups.keys()].sort();
  const people = m.people
    .filter((p) => all.some((t) => t.person_id === p.id))
    .sort((a, b) => a.name.localeCompare(b.name));
  const dueText = (t: Task) =>
    `${firstName(m.person(t.person_id)) || "Unassigned"}${t.due ? ` · due ${fmtDate(t.due)}` : ""}`;
  return (
    <div>
      <PageHero
        title="Coming up"
        sub={
          <span className="block max-w-3xl">
            Tasks that already exist and join people's worklists on their start date. Nothing to do
            here most days.
          </span>
        }
      />
      {!all.length ? (
        <div className="mt-4">
          <Empty>Nothing coming up: every task is already on someone's worklist.</Empty>
        </div>
      ) : (
        <div className="mt-4 rounded-2xl bg-card p-4 shadow-[0_10px_30px_rgba(0,37,76,0.08)] sm:p-5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              {plural(list.length, "task")} starting on {plural(dates.length, "date")}
            </p>
            <select
              aria-label="Whose tasks"
              className={compactFieldClass}
              value={who}
              onChange={(e) => {
                setWho(e.target.value);
                setShown(10);
              }}
            >
              <option value="">Everyone</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          {dates.slice(0, shown).map((d) => {
            // Per project: several tasks on one date become one line.
            const byProject = new Map<string, Task[]>();
            for (const t of groups.get(d)!) {
              const k = t.project_id ?? "";
              byProject.set(k, [...(byProject.get(k) ?? []), t]);
            }
            return (
              <div key={d} className="border-t border-border py-3 first-of-type:border-t-0">
                <h3 className="bb-heading text-[17px] leading-tight">
                  Activates {fmtDate(d)}
                  <span className="ml-2 font-sans text-xs font-normal normal-case tracking-normal text-muted-foreground">
                    in {plural(dayDiff(d) ?? 0, "day")}
                  </span>
                </h3>
                <ul className="mt-1.5 space-y-1 text-sm">
                  {[...byProject].map(([pid, ts]) => {
                    const name = m.project(pid)?.name ?? "Day-to-day";
                    if (ts.length < 3)
                      return ts.map((t) => (
                        <li key={t.id} className="flex flex-wrap justify-between gap-x-4">
                          <span>
                            {t.title}
                            {pid && <span className="text-muted-foreground"> · {name}</span>}
                          </span>
                          <span className="text-muted-foreground">{dueText(t)}</span>
                        </li>
                      ));
                    const key = `${d}:${pid}`;
                    const owners = [
                      ...new Set(ts.map((t) => firstName(m.person(t.person_id)) || "Unassigned")),
                    ];
                    return (
                      <li key={key}>
                        <button
                          type="button"
                          aria-expanded={openKey === key}
                          className="flex w-full flex-wrap justify-between gap-x-4 text-left hover:text-[var(--bb-blue)]"
                          onClick={() => setOpenKey(openKey === key ? null : key)}
                        >
                          <span>
                            {openKey === key ? "▾" : "▸"} {name}: {plural(ts.length, "task")}
                          </span>
                          <span className="text-muted-foreground">
                            {owners.slice(0, 3).join(", ")}
                            {owners.length > 3 ? ` +${owners.length - 3}` : ""}
                          </span>
                        </button>
                        {openKey === key && (
                          <ul className="ml-4 mt-1 space-y-1 border-l border-border pl-3">
                            {ts.map((t) => (
                              <li key={t.id} className="flex flex-wrap justify-between gap-x-4">
                                <span>{t.title}</span>
                                <span className="text-muted-foreground">{dueText(t)}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
          {shown < dates.length && (
            <Button
              size="sm"
              variant="outline"
              className="mt-2 rounded-full"
              onClick={() => setShown(shown + 10)}
            >
              Show later dates ({dates.length - shown} more)
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------- Workload & delegate ----------------

export function Workload() {
  const { m, go } = useCc();
  const rows = [...m.people].sort(
    (a, b) => m.stats(b.id).load - m.stats(a.id).load || a.name.localeCompare(b.name),
  );
  const max = m.maxLoad();
  const busy = rows.filter((p) => m.stats(p.id).open > 0);
  const idle = rows.filter((p) => m.stats(p.id).open === 0);
  // Zero is a quiet dash in every count column, so the real numbers stand out.
  const num = (n: number, cls?: string) =>
    n ? <span className={cls}>{n}</span> : <span className="text-muted-foreground/50">–</span>;
  const fewest = m.people.filter((p) => {
    const s = m.stats(p.id);
    return s.open > 0 && s.load <= LIGHT_LOAD;
  });
  return (
    <div>
      <PageHero
        compact
        title="Workload"
        sub={
          <span className="block max-w-3xl">
            Load = open tasks due in the next {LOAD_DAYS} days, overdue ones included. The same
            limit for everyone: {HEAVY_LOAD} or more is heavy, {LIGHT_LOAD} or fewer is light.
          </span>
        }
      />
      {/* Phones: one card per person instead of the wide table. */}
      <ul className="mt-4 space-y-2 sm:hidden">
        {busy.map((p) => {
          const s = m.stats(p.id);
          const [label, tone] = m.loadLabel(s.load);
          return (
            <li key={p.id}>
              <button
                type="button"
                className="w-full rounded-xl border border-border bg-card p-3 text-left"
                onClick={() => go({ tab: "people", personId: p.id })}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-medium">{p.name}</span>
                  <span className={cn("text-xs font-semibold", LOAD_CLASS[tone])}>{label}</span>
                </div>
                <div className="mt-1.5 h-2 rounded-full bg-muted">
                  <div
                    className={cn("h-2 rounded-full", LOAD_BAR[tone])}
                    style={{ width: `${Math.min(100, (s.load / max) * 100)}%` }}
                  />
                </div>
                <div className="mt-1.5 text-xs text-muted-foreground">
                  {s.open} open
                  {s.overdue.length > 0 && (
                    <span className="font-semibold text-[var(--bb-bad-ink)]">
                      {" "}
                      · {overdueText(s.overdue)}
                    </span>
                  )}
                  {s.bl > 0 && ` · ${s.bl} blocked`}
                  {s.week.length > 0 && ` · ${s.week.length} due in 7 days`}
                </div>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="mt-4 hidden overflow-x-auto rounded-xl border border-border bg-card sm:block">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              {[
                "Person",
                "Load",
                "Open",
                "Critical/high",
                "Overdue",
                "Blocked",
                "Due in 7 days",
                "Top focus",
              ].map((h) => (
                <th key={h} className="px-3 py-2 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {busy.map((p) => {
              const s = m.stats(p.id);
              const [label, tone] = m.loadLabel(s.load);
              return (
                <tr
                  key={p.id}
                  className="cursor-pointer hover:bg-muted/50"
                  onClick={() => go({ tab: "people", personId: p.id })}
                >
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2.5">
                      <Avatar name={p.name} size={28} />
                      <div>
                        <div className="font-medium">{p.name}</div>
                        <div className="text-xs text-muted-foreground">{p.role_title}</div>
                      </div>
                    </div>
                  </td>
                  <td className="min-w-[150px] px-3 py-2">
                    <div className="h-2 rounded-full bg-muted">
                      <div
                        className={cn("h-2 rounded-full", LOAD_BAR[tone])}
                        style={{ width: `${Math.min(100, (s.load / max) * 100)}%` }}
                      />
                    </div>
                    <div className={cn("mt-1 text-xs font-semibold", LOAD_CLASS[tone])}>
                      {label}
                    </div>
                  </td>
                  <td className="px-3 py-2 tabular-nums">{num(s.open)}</td>
                  <td className="px-3 py-2 tabular-nums">{num(s.hi.length)}</td>
                  <td className="px-3 py-2 tabular-nums">
                    {num(s.overdue.length, "font-semibold text-[var(--bb-bad-ink)]")}
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    {num(s.bl, "font-semibold text-[var(--bb-bad-ink)]")}
                  </td>
                  <td className="px-3 py-2 tabular-nums">{num(s.week.length)}</td>
                  <td className="px-3 py-2 text-xs">{m.focusFor(p.id).items[0]?.title ?? ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {idle.length > 0 && (
        <p className="mt-3 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">No open tasks ({idle.length}):</span>{" "}
          {idle.map((p, i) => (
            <span key={p.id}>
              {i > 0 && ", "}
              <button
                type="button"
                className="underline underline-offset-2 hover:text-foreground"
                onClick={() => go({ tab: "people", personId: p.id })}
              >
                {p.name}
              </button>
            </span>
          ))}
        </p>
      )}
      {fewest.length > 0 && (
        <p className="mt-2 text-sm">Lightest next 7 days: {fewest.map((p) => p.name).join(", ")}</p>
      )}
      <Section title="Delegate a new task">
        <DelegateForm />
      </Section>
    </div>
  );
}

function DelegateForm() {
  const { m, actor } = useCc();
  const run = useRun();
  const blank = {
    title: "",
    description: "",
    personId: "",
    priority: "normal",
    due: "",
    projectId: "",
    repeat: "none",
  };
  const [f, setF] = useState(blank);
  const helper = useMemo(() => {
    const p = m.person(f.personId);
    if (!p) return "";
    const s = m.stats(p.id);
    const focus = m
      .focusFor(p.id)
      .items.slice(0, 3)
      .map((t) => t.title)
      .join("; ");
    return `${p.name} has ${s.open} open (${s.hi.length} critical/high, ${s.overdue.length} overdue, ${s.bl} blocked) · ${m.loadLabel(s.load)[0]}.${focus ? ` Current focus: ${focus}.` : ""}`;
  }, [f.personId, m]);
  return (
    <form
      className="grid gap-3 rounded-xl border border-border bg-card p-4 md:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!f.title.trim()) return toast.error("Give the task a title");
        if (!f.personId) return toast.error("Choose who it's for");
        const pr = m.project(f.projectId);
        const p = m.person(f.personId)!;
        if (f.repeat !== "none") {
          if (!f.due) return toast.error("Choose the first due date for a repeating task");
          void run(
            () =>
              saveRecurring(actor, null, {
                title: f.title.trim().slice(0, 250),
                description: f.description.slice(0, 4000),
                person_id: f.personId,
                role_id: null,
                priority: f.priority as Task["priority"],
                cadence: f.repeat as Cadence,
                anchor: f.due,
                lead_days: 0,
                project_id: pr?.id ?? null,
              }),
            `Repeating task set up for ${p.name}`,
          ).then((ok) => ok && setF(blank));
          return;
        }
        void run(
          () =>
            act.createTask(
              actor,
              {
                title: f.title.trim().slice(0, 300),
                description: f.description.slice(0, 4000),
                person_id: f.personId,
                priority: f.priority as Task["priority"],
                due: f.due || null,
                project_id: pr?.id ?? null,
                restricted: !!pr?.restricted,
                via_project: !!pr?.restricted,
                created_by: m.data.myPersonId,
              },
              `Created and assigned to ${p.name}`,
            ),
          `Assigned to ${p.name}`,
        ).then((ok) => ok && setF(blank));
      }}
    >
      <div className="md:col-span-2">
        <Label htmlFor="dg-title">Task</Label>
        <input
          id="dg-title"
          className={fieldClass}
          value={f.title}
          maxLength={300}
          onChange={(e) => setF({ ...f, title: e.target.value })}
          required
        />
      </div>
      <div className="md:col-span-2">
        <Label htmlFor="dg-desc">Description</Label>
        <Textarea
          id="dg-desc"
          value={f.description}
          maxLength={4000}
          rows={2}
          onChange={(e) => setF({ ...f, description: e.target.value })}
        />
      </div>
      <div>
        <Label htmlFor="dg-who">Assign to</Label>
        <select
          id="dg-who"
          className={fieldClass}
          value={f.personId}
          onChange={(e) => setF({ ...f, personId: e.target.value })}
          required
        >
          <option value="">Choose…</option>
          {m.people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label htmlFor="dg-prio">Priority</Label>
        <select
          id="dg-prio"
          className={fieldClass}
          value={f.priority}
          onChange={(e) => setF({ ...f, priority: e.target.value })}
        >
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABEL[p]}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label htmlFor="dg-due">Due</Label>
        <input
          id="dg-due"
          type="date"
          className={fieldClass}
          value={f.due}
          onChange={(e) => setF({ ...f, due: e.target.value })}
        />
      </div>
      <RepeatField id="dg-repeat" value={f.repeat} onChange={(repeat) => setF({ ...f, repeat })} />
      <div>
        <Label htmlFor="dg-proj">Project</Label>
        <select
          id="dg-proj"
          className={fieldClass}
          value={f.projectId}
          onChange={(e) => setF({ ...f, projectId: e.target.value })}
        >
          <option value="">No project (day-to-day)</option>
          {m.projects
            .filter((p) => p.status !== "completed" && p.status !== "cancelled")
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.restricted ? " (restricted)" : ""}
              </option>
            ))}
        </select>
      </div>
      {helper && <p className="text-sm text-muted-foreground md:col-span-2">{helper}</p>}
      <div className="md:col-span-2">
        <Button size="sm" type="submit">
          Assign task
        </Button>
      </div>
    </form>
  );
}
