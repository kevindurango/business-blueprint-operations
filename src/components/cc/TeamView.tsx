import { UrgentPopup } from "./UrgentPopup";
import { useWorkflowTiers } from "@/lib/cc/use-workflow-tiers";
import { checkinLines } from "@/lib/cc/checkin";
import { MeetingsView } from "./Meetings";
import { Check, Eye } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { dayDiff, fmtDate, fmtTime, isMonday, plural } from "@/lib/cc/dates";
import { firstName, isOpen, late, order } from "@/lib/cc/compute";
import * as act from "@/lib/cc/data";
import { statusPatch } from "@/lib/cc/data";
import { PRIORITIES, PRIORITY_LABEL, type Person, type Task } from "@/lib/cc/types";
import {
  Card,
  compactFieldClass,
  ContentSkeleton,
  CountBadge,
  Empty,
  Label,
  Section,
  StatusBar,
  StatusPill,
  fieldClass,
} from "./bits";
import { undoToast, useCc, useRun } from "./context";
import { TaskList } from "./TaskRow";
import { GateList } from "./Steps";
import { RepeatField } from "./Recurring";
import { saveRecurring, type Cadence } from "@/lib/cc/recurring";
import { PageHero } from "./Hero";
import type { MkPart } from "@/components/marketing/MarketingView";
import { useMarketingLevel } from "@/lib/marketing/data";

// Marketing is downloaded the first time its tab is opened.
const MarketingView = lazy(() =>
  import("@/components/marketing/MarketingView").then((m) => ({ default: m.MarketingView })),
);

export function TeamView() {
  const { m, nav, go, actor } = useCc();
  const pid = actor.isAdmin ? (nav.previewId ?? m.data.myPersonId) : m.data.myPersonId;
  const p = m.person(pid);

  return (
    <div>
      {actor.isAdmin && (
        // One slim bar: whose worklist this is, and (when it's someone else's) how changes are recorded.
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-card px-4 py-2.5 text-sm shadow-sm ring-1 ring-border">
          <Eye className="size-4 shrink-0 text-[var(--bb-blue)]" aria-hidden />
          <label htmlFor="preview-as" className="font-semibold">
            Worklist of
          </label>
          <select
            id="preview-as"
            className={cn(compactFieldClass, "w-60 max-w-full")}
            value={pid ?? ""}
            onChange={(e) => go({ previewId: e.target.value || null })}
          >
            {!pid && <option value="">Choose a person…</option>}
            {m.people.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
                {x.id === m.data.myPersonId ? " (me)" : ""}
              </option>
            ))}
          </select>
          {actor.onBehalfOf && (
            <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs text-amber-900">
              You're seeing it as {firstName(p)} does. Changes are recorded as {actor.byLabel} for{" "}
              {firstName(p)}, never as them.
            </span>
          )}
          {actor.onBehalfOf && m.data.myPersonId && (
            <button
              type="button"
              onClick={() => go({ previewId: m.data.myPersonId })}
              className="ml-auto text-xs font-semibold text-[var(--bb-blue)] hover:underline"
            >
              Back to mine
            </button>
          )}
        </div>
      )}
      {!p ? (
        <Empty>
          {actor.isAdmin
            ? "Pick a person to preview their worklist."
            : "Your name isn't on the team list here. Ask an admin."}
        </Empty>
      ) : (
        <PersonWork p={p} />
      )}
    </div>
  );
}

function PersonWork({ p }: { p: Person }) {
  const { m, nav, go, actor } = useCc();
  // Marketing: only for the signed-in person's own view (not an admin previewing someone else).
  const mkLevel = useMarketingLevel(!actor.onBehalfOf).data && !actor.onBehalfOf;
  const [mkPart, setMkPart] = useState<MkPart>("calendar");
  const s = m.stats(p.id);
  // Past dates that only need confirming aren't counted as overdue here (they're shown separately).
  const toConfirm = s.overdue.filter((t) => t.needs_confirmation).length;
  const overdue = s.overdue.length - toConfirm;
  return (
    <div>
      <UrgentPopup p={p} />
      <PageHero
        compact={false}
        eyebrow={fmtDate(m.now)}
        title={
          <>
            Hi <span className="bb-script text-[1.15em]">{firstName(p)}</span>
          </>
        }
        sub={
          s.open ? (
            <>
              {plural(s.open, "open task")},{" "}
              <span
                className={cn(
                  overdue > 0 &&
                    "rounded-full bg-[var(--bb-orange-deep)] px-2 py-0.5 font-bold text-white",
                )}
              >
                {overdue} overdue
              </span>
              {toConfirm > 0 && <span className="text-[#ffd29a]">, {toConfirm} to confirm</span>},{" "}
              {s.bl} blocked.
            </>
          ) : (
            "You have no open tasks."
          )
        }
      >
        <div className="flex w-fit gap-1 rounded-full border border-white/20 bg-white/10 p-1">
          {(
            [
              ["mine", "My work"],
              ["team", "Projects"],
              ["meetings", "Meetings"],
              // Marketing members only (the database decides who that is).
              ...(mkLevel ? ([["marketing", "Marketing"]] as const) : []),
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => go({ teamTab: k })}
              aria-pressed={nav.teamTab === k}
              className={cn(
                "rounded-full px-4 py-1.5 text-sm font-semibold transition",
                nav.teamTab === k
                  ? "bg-white text-[var(--bb-navy)]"
                  : "text-[#cfe3f3] hover:text-white",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </PageHero>
      {nav.teamTab === "marketing" && mkLevel ? (
        <Suspense fallback={<ContentSkeleton label="Loading Marketing" />}>
          <MarketingView
            part={mkPart}
            onPart={setMkPart}
            tabs
            focus={nav.mkFocus}
            onFocusDone={() => go({ mkFocus: null })}
          />
        </Suspense>
      ) : nav.teamTab === "team" ? (
        <MyProjects me={p.id} />
      ) : nav.teamTab === "meetings" ? (
        <MeetingsView mine />
      ) : (
        <MyWork p={p} />
      )}
    </div>
  );
}

function MyWork({ p }: { p: Person }) {
  const { m } = useCc();
  const [adding, setAdding] = useState(false);
  const all = m.tasksOf(p.id);
  const groups: [string, Task[]][] = [
    ["Blocked", all.filter((t) => t.status === "blocked")],
    ["In progress", all.filter((t) => t.status === "in_progress")],
    ["To do", all.filter((t) => t.status === "not_started")],
    [
      "Done recently",
      all.filter((t) => t.status === "done" && (dayDiff(t.completed_at) ?? -999) >= -14),
    ],
  ];
  const mss = m.milestonesOf(p.id);
  return (
    <div>
      {/* 1. What to do today */}
      <FocusCard p={p} />
      {/* 2. The daily check-in message */}
      <CheckIn p={p} />
      {/* 3. Everything assigned to me, with adding a task right here */}
      <Section
        id="my-tasks"
        title="My tasks"
        count={all.filter((t) => t.status !== "done").length}
        action={
          !adding && (
            <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
              + Add a task
            </Button>
          )
        }
      >
        {adding && (
          <div className="mb-4">
            <NewTaskForm p={p} onDone={() => setAdding(false)} />
          </div>
        )}
        {all.length ? (
          <div className="space-y-5">
            {groups
              .filter(([, ts]) => ts.length)
              .map(([title, ts]) => (
                <div key={title}>
                  <h3 className="mb-2 flex items-center text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {title}
                    <CountBadge n={ts.length} />
                  </h3>
                  <TaskList tasks={[...ts].sort(order)} />
                </div>
              ))}
          </div>
        ) : (
          <Empty>Nothing assigned to you yet.</Empty>
        )}
      </Section>
      {mss.length > 0 && (
        <Section title="My milestones" count={mss.length}>
          <ul className="space-y-2">
            {mss.map((x) => (
              <li key={x.id} className="rounded-xl border border-border bg-card p-3 text-sm">
                <span className="font-medium">{x.name}</span> · {m.project(x.project_id)?.name}
                {x.due && ` · due ${fmtDate(x.due)}`}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

function CheckIn({ p }: { p: Person }) {
  const { m, actor } = useCc();
  const [forceMonday, setForceMonday] = useState(false);
  const monday = forceMonday || isMonday(m.now);
  const focus = m.focusFor(p.id).items;
  const weekDefault = useMemo(() => {
    const list = m
      .tasksOf(p.id)
      .filter((t) => isOpen(t) && t.status !== "blocked")
      .sort(order)
      .filter((t) => t.status === "in_progress" || (dayDiff(t.due) ?? 999) <= 7);
    return checkinLines((list.length ? list : focus).map((t) => t.title));
  }, [m, p.id, focus]);
  // Similar tasks (e.g. the same step for several sessions) become one line, without dates.
  const todayDefault = checkinLines(focus.map((t) => t.title));
  const key = `${p.id}_${m.now}`;
  const [state, setState] = useState({
    key,
    rating: 0,
    today: todayDefault,
    week: weekDefault,
    edited: { today: false, week: false },
  });
  useEffect(() => {
    setState((s) =>
      s.key !== key
        ? {
            key,
            rating: 0,
            today: todayDefault,
            week: weekDefault,
            edited: { today: false, week: false },
          }
        : {
            ...s,
            today: s.edited.today ? s.today : todayDefault,
            week: s.edited.week ? s.week : weekDefault,
          },
    );
  }, [key, todayDefault, weekDefault]);
  const parts: string[] = [];
  if (monday) parts.push(`This week:\n${state.week.trim()}`);
  parts.push(`Today's priorities:\n${state.today.trim()}`);
  if (state.rating) parts.push(`${state.rating}/10`);
  const text = parts.join("\n\n");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(
        `Copied. Paste it into Flock.${state.rating ? "" : " Tip: pick your rating out of 10 first."}`,
      );
    } catch {
      toast("Select the text and press Cmd+C (or Ctrl+C) to copy, then paste into Flock.");
    }
  };
  return (
    <Card className="mt-6 p-4 shadow-[0_10px_30px_rgba(0,37,76,0.08)] sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="bb-heading flex items-center gap-3 text-[22px] leading-tight">
          <span aria-hidden className="h-5 w-1.5 rounded-full bg-[var(--bb-green)]" />
          Daily check-in
        </h2>
        {actor.isAdmin && (
          <Button size="sm" variant="ghost" onClick={() => setForceMonday(!forceMonday)}>
            {forceMonday ? "Show today's version" : "Preview the Monday version"}
          </Button>
        )}
      </div>
      <div className={cn("mt-3 grid gap-3", monday && "md:grid-cols-2")}>
        {monday && (
          <div>
            <Label htmlFor="ci-week">This week</Label>
            <Textarea
              id="ci-week"
              rows={5}
              value={state.week}
              onChange={(e) =>
                setState({
                  ...state,
                  week: e.target.value,
                  edited: { ...state.edited, week: true },
                })
              }
            />
          </div>
        )}
        <div>
          <Label htmlFor="ci-today">Today's priorities</Label>
          <Textarea
            id="ci-today"
            rows={5}
            value={state.today}
            onChange={(e) =>
              setState({
                ...state,
                today: e.target.value,
                edited: { ...state.edited, today: true },
              })
            }
          />
        </div>
      </div>
      <div className="mt-4">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-medium">How are you going?</span>
          <span className="text-[11px] text-muted-foreground">1 rough · 10 great</span>
        </div>
        {/* Big enough to tap on a phone: two rows of five there, one row of ten on wider screens. */}
        <div
          className="mt-2 grid grid-cols-5 gap-1.5 sm:grid-cols-10"
          role="radiogroup"
          aria-label="How are you going, from 1 to 10"
        >
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
            <Button
              key={n}
              size="sm"
              role="radio"
              aria-checked={state.rating === n}
              variant={state.rating === n ? "default" : "outline"}
              className="h-11 w-full rounded-xl p-0 text-base sm:h-10"
              onClick={() => setState({ ...state, rating: n })}
            >
              {n}
            </Button>
          ))}
        </div>
      </div>
      <details className="mt-3">
        <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
          Preview the message
        </summary>
        <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-muted p-3 text-xs">{text}</pre>
      </details>
      <Button size="sm" className="mt-2" onClick={() => void copy()}>
        Copy for Flock
      </Button>
    </Card>
  );
}

function FocusCard({ p }: { p: Person }) {
  const { m, actor } = useCc();
  const run = useRun();
  const [picking, setPicking] = useState(false);
  const focus = m.focusFor(p.id);
  const options = m
    .tasksOf(p.id)
    .filter((t) => t.status === "not_started" || t.status === "in_progress")
    .sort(order);
  const [sel, setSel] = useState<string[]>([]);
  const blocked = m.tasksOf(p.id).filter((t) => t.status === "blocked").length;
  const isChosen = focus.chosen && Array.isArray(focus.chosen.ids);
  const save = (ids: string[] | null) =>
    void run(
      () => act.setFocus(p.id, m.now, ids),
      ids ? "Today's focus saved" : "Back to the suggestion",
    ).then((ok) => ok && setPicking(false));
  // Reasons beyond the due date and status already shown (those were repeated: "Due tomorrow · Due tomorrow").
  const whyExtra = (t: Task) =>
    (focus.why?.get(t.id) ?? []).filter(
      (w) => !/^(overdue|due)\b/i.test(w) && !/in progress/i.test(w),
    );
  // Tick it off here; locked steps (still waiting on another) can't be done yet.
  const canTick = (t: Task) =>
    (actor.isAdmin || t.person_id === m.data.myPersonId) && !m.isLocked(t) && !t.restricted;
  const tick = (t: Task) =>
    void run(() => act.setStatus(t.id, "done"), undefined, {
      patch: statusPatch(t.id, "done"),
    }).then(
      (ok) =>
        ok &&
        undoToast(
          `Done: ${t.title.slice(0, 60)}`,
          () =>
            void run(() => act.setStatus(t.id, t.status, t.blocked_reason ?? ""), "Undone", {
              patch: statusPatch(t.id, t.status, t.blocked_reason ?? ""),
            }),
        ),
    );
  return (
    <Section
      className="mt-0 bg-gradient-to-br from-white to-[#EEF6FC] dark:from-card dark:to-secondary"
      accent="aqua"
      title="Today's focus"
      action={
        !picking && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setSel(focus.items.map((t) => t.id));
              setPicking(true);
            }}
          >
            Adjust
          </Button>
        )
      }
    >
      <p className="-mt-2 mb-2 text-xs text-muted-foreground">
        {isChosen
          ? `Set by ${focus.chosen!.by_label === actor.byLabel ? "you" : focus.chosen!.by_label} at ${fmtTime(focus.chosen!.at)}`
          : "Suggested from priority, due dates and status. Adjust it if it's not right."}
      </p>
      {picking ? (
        <Card>
          <p className="mb-2 text-sm text-muted-foreground">Pick up to 5 for today.</p>
          <ul className="space-y-1">
            {options.map((t) => (
              <li key={t.id}>
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={sel.includes(t.id)}
                    onChange={(e) => {
                      if (e.target.checked && sel.length >= 5) return toast("Kept the first 5");
                      setSel(e.target.checked ? [...sel, t.id] : sel.filter((x) => x !== t.id));
                    }}
                  />
                  <span>
                    {t.title}{" "}
                    <span className="text-xs text-muted-foreground">· {m.dueText(t)}</span>
                    {focus.suggestedIds.has(t.id) && (
                      <span className="ml-1 rounded-full bg-sky-100 px-1.5 text-[10px] font-semibold text-sky-900">
                        Suggested
                      </span>
                    )}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => save(sel)}>
              Save today's focus
            </Button>
            <Button size="sm" variant="outline" onClick={() => save(null)}>
              Use the suggestion
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPicking(false)}>
              Cancel
            </Button>
          </div>
        </Card>
      ) : focus.items.length ? (
        <ol className="space-y-2">
          {focus.items.map((t, i) => (
            <li
              key={t.id}
              className="flex items-start gap-3 rounded-xl border border-border bg-card p-3 text-sm"
            >
              <span className="font-display text-lg font-semibold text-muted-foreground">
                {i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {t.status !== "not_started" && <StatusPill status={t.status} />}
                  <span className="font-medium">{t.title}</span>
                </div>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  {[m.where(t), m.dueText(t), ...whyExtra(t)].filter(Boolean).join(" · ")}
                </div>
              </div>
              {canTick(t) && (
                <button
                  type="button"
                  onClick={() => tick(t)}
                  aria-label={`Mark done: ${t.title}`}
                  title="Mark done"
                  className="grid size-8 shrink-0 place-items-center rounded-full border border-border text-muted-foreground transition hover:border-[var(--bb-green)] hover:bg-[var(--bb-green)]/15 hover:text-[var(--bb-good-ink)]"
                >
                  <Check className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <Empty>Nothing to focus on right now.</Empty>
      )}
      {blocked > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">
          {plural(blocked, "blocked task")} need unblocking first; they're not counted as focus.
        </p>
      )}
    </Section>
  );
}

function NewTaskForm({ p, onDone }: { p: Person; onDone: () => void }) {
  const { m, actor, nav } = useCc();
  const run = useRun();
  const [f, setF] = useState({
    title: "",
    description: "",
    due: "",
    priority: "normal",
    projectId: "",
    milestoneId: "",
    repeat: "none",
  });
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch });
  const standardMs = m.milestones
    .filter((x) => !x.restricted)
    .sort(
      (a, b) =>
        Number(b.owner_id === p.id) - Number(a.owner_id === p.id) || a.name.localeCompare(b.name),
    );
  const standardProjects = m.projects.filter(
    (x) => !x.restricted && x.status !== "completed" && x.status !== "cancelled",
  );
  const preview = actor.isAdmin && nav.previewId === p.id;
  return (
    <form
      className="grid gap-3 rounded-xl border border-border bg-card p-4 md:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!f.title.trim()) return toast.error("Give the task a title");
        if (actor.isAdmin && f.repeat !== "none") {
          if (!f.due) return toast.error("Choose the first due date for a repeating task");
          const ms = m.milestone(f.milestoneId);
          void run(
            () =>
              saveRecurring(actor, null, {
                title: f.title.trim().slice(0, 250),
                description: f.description.slice(0, 4000),
                person_id: p.id,
                role_id: null,
                priority: f.priority as Task["priority"],
                cadence: f.repeat as Cadence,
                anchor: f.due,
                lead_days: 0,
                project_id: ms?.project_id ?? (f.projectId || null),
              }),
            "Repeating task set up",
          ).then((ok) => ok && onDone());
          return;
        }
        if (actor.isAdmin) {
          const ms = m.milestone(f.milestoneId);
          void run(
            () =>
              act.createTask(
                { ...actor, onBehalfOf: preview && p.id !== m.data.myPersonId ? p.id : null },
                {
                  title: f.title.trim().slice(0, 300),
                  description: f.description.slice(0, 4000),
                  person_id: p.id,
                  due: f.due || null,
                  priority: f.priority as Task["priority"],
                  project_id: ms?.project_id ?? (f.projectId || null),
                  milestone_id: ms?.id ?? null,
                  created_by: m.data.myPersonId,
                },
                "Added this task",
              ),
            p.id !== m.data.myPersonId
              ? `Task added for ${firstName(p)} (recorded as ${actor.byLabel})`
              : "Task added",
          ).then((ok) => ok && onDone());
          return;
        }
        void run(
          () =>
            act.addMyTask({
              ...f,
              title: f.title.trim().slice(0, 300),
              description: f.description.slice(0, 4000),
              due: f.due || null,
            }),
          "Task added",
        ).then((ok) => ok && onDone());
      }}
    >
      <div className="md:col-span-2">
        <Label htmlFor="nt-title">Task</Label>
        <input
          id="nt-title"
          className={fieldClass}
          value={f.title}
          maxLength={300}
          onChange={(e) => set({ title: e.target.value })}
          required
        />
      </div>
      <div className="md:col-span-2">
        <Label htmlFor="nt-desc">Details</Label>
        <Textarea
          id="nt-desc"
          rows={2}
          value={f.description}
          maxLength={4000}
          onChange={(e) => set({ description: e.target.value })}
        />
      </div>
      <div>
        <Label htmlFor="nt-due">Due</Label>
        <input
          id="nt-due"
          type="date"
          className={fieldClass}
          value={f.due}
          onChange={(e) => set({ due: e.target.value })}
        />
      </div>
      {actor.isAdmin && (
        <RepeatField id="nt-repeat" value={f.repeat} onChange={(repeat) => set({ repeat })} />
      )}
      <div>
        <Label htmlFor="nt-prio">Priority</Label>
        <select
          id="nt-prio"
          className={fieldClass}
          value={f.priority}
          onChange={(e) => set({ priority: e.target.value })}
        >
          {PRIORITIES.map((x) => (
            <option key={x} value={x}>
              {PRIORITY_LABEL[x]}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label htmlFor="nt-ms">Milestone</Label>
        <select
          id="nt-ms"
          className={fieldClass}
          value={f.milestoneId}
          onChange={(e) => set({ milestoneId: e.target.value })}
        >
          <option value="">No milestone</option>
          {standardMs.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label htmlFor="nt-proj">Project</Label>
        <select
          id="nt-proj"
          className={fieldClass}
          value={f.projectId}
          disabled={!!f.milestoneId}
          onChange={(e) => set({ projectId: e.target.value })}
        >
          <option value="">No project (day-to-day)</option>
          {standardProjects.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </div>
      <div className="flex gap-2 md:col-span-2">
        <Button size="sm" type="submit">
          Add task
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** The projects this person is involved in: they lead it, own one of its milestones or have a task in it.
 *  Each shows its progress, and its open work by person (the team's own tasks, not management-only ones). */
function MyProjects({ me }: { me: string }) {
  const { m } = useCc();
  // Only big events and special projects: routine (small and medium) event projects stay out of this list
  // (their tasks are in My work as usual).
  const tiers = useWorkflowTiers();
  const isRoutineEvent = (pr: (typeof m.projects)[number]) => {
    if (!pr.event || !pr.workflow || !tiers) return false;
    const t = tiers[pr.workflow];
    return !!t && !t.includes("big");
  };
  const involved = m.projects
    .filter(
      (pr) =>
        pr.status !== "cancelled" &&
        !isRoutineEvent(pr) &&
        (pr.lead_id === me ||
          m.projMs(pr.id).some((x) => x.owner_id === me) ||
          m.projTasks(pr.id).some((t) => t.person_id === me)),
    )
    .sort(
      (a, b) =>
        Number(a.status === "completed") - Number(b.status === "completed") ||
        (a.target ?? "9999").localeCompare(b.target ?? "9999") ||
        a.name.localeCompare(b.name),
    );
  if (!involved.length)
    return (
      <div className="mt-6">
        <Empty>You're not part of any project yet.</Empty>
      </div>
    );
  return (
    <Section
      title="My projects"
      count={involved.length}
      description="Big events and special projects you lead, own a milestone in, or have tasks in. Regular events (Workshop Wednesday, AI Friday, Dale Direct, Deep Dive, A-Teams…) aren't listed here; their tasks are in My work."
    >
      <div className="space-y-3">
        {involved.map((pr) => {
          const ts = m.projTasks(pr.id).filter((t) => !t.restricted);
          const c = m.counts(ts);
          const open = ts.filter((t) => isOpen(t) && !m.isScheduled(t) && t.person_id);
          const mine = open.filter((t) => t.person_id === me);
          const overdue = open.filter((t) => late(t) && !t.needs_confirmation).length;
          const n = dayDiff(pr.target);
          const byPerson = m.people
            .map((x) => ({ x, list: open.filter((t) => t.person_id === x.id).sort(order) }))
            .filter((g) => g.list.length)
            .sort((a, b) => Number(b.x.id === me) - Number(a.x.id === me));
          return (
            <details
              key={pr.id}
              className={cn(
                "rounded-xl border border-border bg-card p-4",
                overdue > 0 && "border-l-4 border-l-[var(--bb-orange-deep)]",
              )}
            >
              <summary className="cursor-pointer list-none">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-display text-lg font-semibold">{pr.name}</div>
                    <div className="text-xs text-muted-foreground">
                      Lead: {m.person(pr.lead_id)?.name ?? "No lead"}
                      {pr.lead_id === me && " (you)"}
                      {pr.target &&
                        ` · due ${fmtDate(pr.target)}${n !== null && n >= 0 && pr.status !== "completed" ? ` · ${plural(n, "day")} to go` : ""}`}
                      {pr.status === "completed" && " · completed"}
                      {pr.status === "on_hold" && " · on hold"}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    {overdue > 0 && (
                      <span className="cc-tone-solid-bad rounded-full px-2 py-0.5 font-bold">
                        {overdue} overdue
                      </span>
                    )}
                    <span className="cc-tone-info rounded-full px-2 py-0.5 font-semibold">
                      {mine.length
                        ? `${plural(mine.length, "task")} for you`
                        : "Nothing open for you"}
                    </span>
                  </div>
                </div>
                <div className="mt-3">
                  <StatusBar c={c} />
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {c.done} of {c.total} tasks done · {c.in_progress} in progress · {c.blocked}{" "}
                  blocked · Open to see who's doing what
                </div>
              </summary>
              <div className="mt-3 space-y-3 border-t border-border pt-3">
                {m.projectGates(pr.id).length > 0 && (
                  <div>
                    <div className="text-sm font-semibold">Confirmations from other teams</div>
                    <GateList gates={m.projectGates(pr.id)} projectId={pr.id} />
                  </div>
                )}
                {byPerson.length ? (
                  byPerson.map(({ x, list }) => (
                    <div key={x.id}>
                      <div className="text-sm font-semibold">
                        {x.name}
                        {x.id === me && " (you)"}{" "}
                        <span className="font-normal text-muted-foreground">
                          {list.length} open
                        </span>
                      </div>
                      <ul className="mt-1 space-y-1">
                        {list.map((t) => (
                          <li key={t.id} className="text-sm">
                            <span
                              className={cn(
                                late(t) &&
                                  !t.needs_confirmation &&
                                  "font-semibold text-[var(--bb-bad-ink)]",
                              )}
                            >
                              {t.title}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {" "}
                              · {m.dueText(t)}
                              {t.status === "blocked" &&
                                t.blocked_reason &&
                                ` · Blocked: ${t.blocked_reason}`}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-muted-foreground">No open tasks in this project.</p>
                )}
              </div>
            </details>
          );
        })}
      </div>
    </Section>
  );
}
