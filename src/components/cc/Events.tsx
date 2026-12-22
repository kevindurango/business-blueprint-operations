import { avoidClosure } from "@/lib/cc/schedule";
import { EventChanges } from "./EventChanges";
import { EventsWaiting, EventsWaitingEmpty } from "./EventsWaiting";
import { Check, Pencil } from "lucide-react";
import { useMemo, useState } from "react";
import { firstName } from "@/lib/cc/compute";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { addDays, fmtDate, fmtDateYear, plural, toWeekday } from "@/lib/cc/dates";
import * as ev from "@/lib/cc/event-actions";
import {
  EVENTS_QUERY_KEY,
  isEventDay,
  includedKeys,
  noWorkflowNeeded,
  needsWorkflowDate,
  leaveMove,
  proposal,
  roleInfo,
  srcLabel,
  tierOf,
  typeOfEvent,
  useEventData,
  type CalEvent,
  type Draft,
  type EventData,
  type Proposal,
  type ProposedTask,
} from "@/lib/cc/events";
import { leaveByPerson, leaveText, onLeave } from "@/lib/cc/schedule";
import {
  Card,
  Empty,
  Label,
  LoadingPage,
  Pill,
  Section,
  fieldClass,
  compactFieldClass,
} from "./bits";
import { PageHero } from "./Hero";
import { WorkflowsPage } from "./WorkflowEditor";
import { useCc, useRun } from "./context";

/** A pill whose text can be long (a list of steps, a reason): wraps instead of widening the row. */
const WRAP = "h-auto min-h-[22px] whitespace-normal py-1 leading-snug";

type Sub = "types" | "workflows";

/** Events: Upcoming (the calendar's events and where each stands) or To approve (big events waiting for you).
 *  Setup: workflows & event types. */
export function EventsView({ part = "upcoming" }: { part?: "upcoming" | "approve" | "setup" }) {
  const q = useEventData(true);
  const [sub, setSub] = useState<Sub>("types");
  if (q.isLoading) return <LoadingPage label="Loading the calendar and workflow reference" />;
  if (q.isError) return <Empty>Couldn't load events ({(q.error as Error).message}).</Empty>;
  const data = q.data!;
  if (!data.ref)
    return (
      <Empty>
        No event reference loaded yet. Run the Command Centre data import (it carries the workflows
        and event types).
      </Empty>
    );
  if (part === "approve")
    return (
      <div>
        <PageHero
          title="To approve"
          sub={
            <span className="block max-w-3xl">
              Only big events land here now. This is the one place to approve events. Small and
              medium events with a finished workflow create their tasks by themselves.
            </span>
          }
        />
        <EventsWaiting all />
        <EventChanges />
        <EventsWaitingEmpty />
      </div>
    );
  if (part === "setup") {
    const subs: [Sub, string][] = [
      ["types", "Event types & tiers"],
      ["workflows", "Workflows"],
    ];
    return (
      <div>
        <PageHero
          title="Workflows & event types"
          sub={
            <span className="block max-w-3xl">
              Each event type's tier and workflow (or no workflow needed), and the steps each
              workflow creates. You come here when something changes, not every week.
            </span>
          }
        />
        <div className="mt-4 flex flex-wrap gap-1">
          {subs.map(([id, label]) => (
            <Button
              key={id}
              size="sm"
              variant={sub === id ? "default" : "outline"}
              className="rounded-full"
              onClick={() => setSub(id)}
            >
              {label}
            </Button>
          ))}
        </div>
        <div className="mt-6">
          {sub === "types" && <TypesAndTiers data={data} />}
          {sub === "workflows" && <WorkflowsPage data={data} />}
        </div>
      </div>
    );
  }
  return (
    <div>
      <PageHero
        title="Upcoming events"
        sub="Every event in the calendar and where its workflow is up to."
      />
      <div className="mt-6">
        <CalendarEvents data={data} />
      </div>
    </div>
  );
}

function useEventsRun() {
  const run = useRun();
  const qc = useQueryClient();
  return (fn: () => Promise<unknown>, success?: string) =>
    run(fn, success).then(async (ok) => {
      await qc.invalidateQueries({ queryKey: EVENTS_QUERY_KEY });
      return ok;
    });
}

// ---------------- Calendar events ----------------

function CalendarEvents({ data }: { data: EventData }) {
  const { m } = useCc();
  const ref = data.ref!;
  const [showPast, setShowPast] = useState(false);
  const { nav } = useCc();
  const [selected, setSelected] = useState<string | null>(nav.eventKey ?? null); // event key
  const [filter, setFilter] = useState<RowKind | "all" | null>(null); // null: chosen on first view
  // Which part of the year is listed: the next two months, everything, or one month ("2027-03").
  const [scope, setScope] = useState<string>("soon");
  const draftByKey = new Map(data.drafts.map((d) => [d.key, d]));
  const sel = data.calendar.find((e) => e.key === selected) ?? null;
  const roles = roleInfo(
    data,
    m.people.map((p) => p.id),
  );
  // Only 2027 events onwards get workflows (and approvals).
  const inRange = data.calendar.filter(
    (e) => needsWorkflowDate(e) && (showPast || (e.end ?? e.start) >= addDays(m.now, -7)),
  );
  const statuses = new Map(inRange.map((e) => [e.key, rowStatus(e, data, roles, draftByKey)]));
  const soonEnd = addDays(m.now, 61);
  const months = groupByMonth(inRange).map(([ym, list]) => [ym, list.length] as const);
  const inScope = inRange.filter((e) =>
    scope === "all" ? true : scope === "soon" ? e.start <= soonEnd : e.start.startsWith(scope),
  );
  const counts = { all: inScope.length } as Record<RowKind | "all", number>;
  for (const k of Object.keys(ROW_KIND_LABEL) as RowKind[])
    counts[k] = inScope.filter((e) => statuses.get(e.key)!.kind === k).length;
  // Start on the events whose type needs choosing, when there are any: that's the work here.
  const shownFilter = filter ?? (counts.review ? "review" : "all");
  const rows = inScope.filter(
    (e) => shownFilter === "all" || statuses.get(e.key)!.kind === shownFilter,
  );
  const soonCount = inRange.filter((e) => e.start <= soonEnd).length;
  const selProposal = sel ? proposal(ref, data.settings, data.calendar, sel, roles) : null;

  // Reference events (typed in from the 2027 Master Calendar) that aren't in the calendar yet.
  const missing = ref.CAL_EVENTS.filter(
    (r) =>
      !data.calendar.some((c) => c.start === r.start && typeOfEvent(c, data.settings) === r.type),
  );

  return (
    <div>
      {selProposal && (
        <ProposalPanel
          key={selProposal.key}
          p={selProposal}
          draft={draftByKey.get(selProposal.key)}
          data={data}
          onClose={() => setSelected(null)}
        />
      )}
      {sel && !selProposal && (
        <Card className="mb-4">
          This event's type has no workflow yet, so it can't be turned into a project.{" "}
          <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>
            Close
          </Button>
        </Card>
      )}
      {/* When: the next two months, the whole list, or one month. */}
      <div
        className="mb-3 flex items-center gap-1 overflow-x-auto rounded-full bg-card p-1 shadow-sm ring-1 ring-border"
        role="group"
        aria-label="Which events to list"
      >
        {(
          [
            ["soon", "Next 2 months", soonCount],
            ["all", "All", inRange.length],
            ...months.map(([ym, n]) => [ym, shortMonth(ym), n] as const),
          ] as const
        ).map(([id, label, n], i) => [
          i === 2 && (
            <span key="divider" aria-hidden className="mx-1 h-5 w-px shrink-0 bg-border" />
          ),
          <button
            key={id}
            type="button"
            aria-pressed={scope === id}
            onClick={() => setScope(id)}
            className={cn(
              "shrink-0 rounded-full px-3 py-1 text-sm font-medium whitespace-nowrap transition",
              scope === id
                ? "bg-[var(--bb-navy)] text-white dark:bg-[var(--bb-blue)]"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
              i === 2 && "ml-1",
            )}
          >
            {label}
            <span className="ml-1.5 text-xs tabular-nums opacity-70">{n}</span>
          </button>,
        ])}
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        {(["all", ...(Object.keys(ROW_KIND_LABEL) as RowKind[])] as const).map((k) =>
          k !== "all" && !counts[k] ? null : (
            <Button
              key={k}
              size="sm"
              variant={shownFilter === k ? "default" : "outline"}
              className="h-8 rounded-full px-3"
              aria-pressed={shownFilter === k}
              onClick={() => setFilter(k)}
            >
              {k === "all" ? "All statuses" : ROW_KIND_LABEL[k]}
              <span className="tabular-nums opacity-70">{counts[k]}</span>
            </Button>
          ),
        )}
        <label className="ml-auto flex items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={showPast}
            onChange={(e) => setShowPast(e.target.checked)}
          />{" "}
          Show past events
        </label>
      </div>
      <p className="mb-2 text-xs text-muted-foreground">
        Workflows start with 2027 events. Events before then need no approval; tasks added by hand
        for them work as normal.
      </p>
      {!rows.length ? (
        <Empty>
          {shownFilter === "all" ? "No events in this period." : "No events match this filter."}{" "}
          {scope !== "all" && (
            <Button size="sm" variant="link" className="h-auto p-0" onClick={() => setScope("all")}>
              Show the whole list
            </Button>
          )}
        </Empty>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          {/* On phones each row becomes a small card (cc-stack-table in styles.css). */}
          <table className="cc-stack-table w-full text-sm md:min-w-[760px]">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                {["Date", "Event", "Type", "Tier", "Workflow", ""].map((h, i) => (
                  <th key={i} className="px-3 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            {groupByMonth(rows).map(([month, list]) => (
              <tbody key={month} className="divide-y divide-border border-t border-border">
                <tr className="bg-muted/50">
                  <th
                    colSpan={6}
                    scope="colgroup"
                    className="px-3 py-1.5 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                  >
                    {monthLabel(month)}
                    <span className="ml-2 font-normal normal-case tracking-normal">
                      {plural(list.length, "event")}
                    </span>
                  </th>
                </tr>
                {list.map((e) => (
                  <EventRow
                    key={e.key}
                    e={e}
                    data={data}
                    st={statuses.get(e.key)!}
                    onOpen={() => {
                      setSelected(e.key);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                  />
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
      {missing.length > 0 && (
        <Section title="2027 events not in the calendar yet" count={missing.length}>
          <p className="mb-2 max-w-3xl text-sm text-muted-foreground">
            These were typed into the Command Centre from the 2027 Master Calendar V2. The calendar
            is the source of truth, so add them there (here, or in the calendar itself) to plan
            their work. Adding one makes it visible in every calendar view.
          </p>
          <RefEvents events={missing} />
        </Section>
      )}
    </div>
  );
}

type RowKind = "review" | "todo" | "approved" | "noworkflow" | "notneeded";
const ROW_KIND_LABEL: Record<RowKind, string> = {
  review: "Type needs review",
  todo: "Not created yet",
  approved: "Approved",
  noworkflow: "No workflow yet",
  notneeded: "No workflow needed",
};
type RowStatus = {
  kind: RowKind;
  label: string;
  typeId: string | null;
  tier: { label: string; leadText: string } | null;
  p: Proposal | null;
  draft?: Draft;
};

/** What a calendar event's row shows: its type, tier, workflow proposal and where it stands. */
function rowStatus(
  e: CalEvent,
  data: EventData,
  roles: ReturnType<typeof roleInfo>,
  draftByKey: Map<string, Draft>,
): RowStatus {
  const ref = data.ref!;
  const typeId = typeOfEvent(e, data.settings) ?? null;
  const etype = ref.ETYPES.find((t) => t.id === typeId);
  const tierId = typeId ? tierOf(ref, data.settings, typeId) : null;
  const tier = tierId ? ref.TIERS[tierId] : null;
  const p = etype?.wf ? proposal(ref, data.settings, data.calendar, e, roles) : null;
  const draft = p ? draftByKey.get(p.key) : undefined;
  const kind: RowKind = noWorkflowNeeded(data.settings, typeId)
    ? "notneeded"
    : !etype
      ? "review"
      : !etype.wf
        ? tier
          ? "noworkflow"
          : "review"
        : draft?.status === "approved"
          ? "approved"
          : "todo";
  return {
    kind,
    label: kind === "approved" ? "Approved · project created" : ROW_KIND_LABEL[kind],
    typeId,
    tier,
    p,
    draft,
  };
}

const groupByMonth = (rows: CalEvent[]) => {
  const groups = new Map<string, CalEvent[]>();
  for (const e of rows)
    groups.set(e.start.slice(0, 7), [...(groups.get(e.start.slice(0, 7)) ?? []), e]);
  return [...groups.entries()];
};
const shortMonth = (ym: string) =>
  new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1).toLocaleDateString("en-AU", {
    month: "short",
    // "Mar 2027", not "Mar 27", which reads like a date.
    year: ym.slice(0, 4) === String(new Date().getFullYear()) ? undefined : "numeric",
  });
const monthLabel = (ym: string) =>
  new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1).toLocaleDateString("en-AU", {
    month: "long",
    year: "numeric",
  });

function EventRow({
  e,
  data,
  st,
  onOpen,
}: {
  e: CalEvent;
  data: EventData;
  st: RowStatus;
  onOpen: () => void;
}) {
  const ref = data.ref!;
  const run = useEventsRun();
  const { typeId, tier, p, draft, label: status } = st;
  const overridden = data.settings.eventTypes[e.key] !== undefined;
  const [editing, setEditing] = useState(false);
  return (
    <tr>
      <td className="whitespace-nowrap px-3 py-2">
        {fmtDate(e.start)}
        {e.end && e.end !== e.start && ` – ${fmtDate(e.end)}`} {e.start.slice(0, 4)}
      </td>
      <td className="px-3 py-2 font-medium">{e.title}</td>
      <td className="px-3 py-2">
        {!typeId || editing ? (
          <select
            className={cn(compactFieldClass, "min-w-[150px]")}
            autoFocus={editing}
            onBlur={() => setEditing(false)}
            value={typeId ?? ""}
            aria-label={`Event type for ${e.title}`}
            onChange={(x) => {
              const eventTypes = { ...data.settings.eventTypes };
              if (x.target.value) eventTypes[e.key] = x.target.value;
              else delete eventTypes[e.key];
              void run(
                () => ev.saveEventSettings({ ...data.settings, eventTypes }),
                "Event type saved",
              );
              setEditing(false);
            }}
          >
            <option value="">Needs review</option>
            {ref.ETYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        ) : (
          <span className="inline-flex items-center gap-1.5">
            {ref.ETYPES.find((t) => t.id === typeId)?.label ?? typeId}
            <button
              type="button"
              onClick={() => setEditing(true)}
              aria-label={`Change the event type for ${e.title}`}
              title="Change the event type"
              className="rounded p-1 text-muted-foreground opacity-60 hover:bg-muted hover:text-foreground hover:opacity-100 focus-visible:opacity-100"
            >
              <Pencil className="size-3.5" aria-hidden />
            </button>
          </span>
        )}
        {overridden && <span className="ml-1 text-[11px] text-muted-foreground">set by you</span>}
      </td>
      <td className="px-3 py-2">
        {tier ? (
          `${tier.label} · ${tier.leadText}`
        ) : (
          <span className="text-muted-foreground">Needs review</span>
        )}
      </td>
      <td className="px-3 py-2">
        {draft?.status === "approved" ? (
          // Done: a quiet tick, so the rows that still need something stand out.
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--bb-green-ink,#3d7a1f)] dark:text-[var(--bb-green)]">
            <Check className="size-3.5" aria-hidden />
            {status}
          </span>
        ) : (
          <Pill className="border border-border text-muted-foreground">{status}</Pill>
        )}
      </td>
      <td className="px-3 py-2 text-right">
        {p && (
          <Button size="sm" variant="outline" onClick={onOpen}>
            {draft?.status === "approved" ? "Open" : "Review workflow"}
          </Button>
        )}
      </td>
    </tr>
  );
}

const REF_CATEGORY: Record<string, { category: string; days?: string[] }> = {
  dd: { category: "deepdive" },
  ww: { category: "workshop" },
  conf: { category: "masterclass", days: ["masterclass", "blueprint", "blueprint", "roundtable"] },
  ft: { category: "fasttrack" },
  igrow: { category: "igrow" },
  adventure: { category: "adventureclub" },
  intl: { category: "conference" },
  masters: { category: "masters" },
  tour: { category: "tour" },
  wbs: { category: "wealth" },
};

function RefEvents({
  events,
}: {
  events: { key: string; title: string; type: string; start: string; end?: string; src: string }[];
}) {
  const run = useEventsRun();
  return (
    <ul className="divide-y divide-border rounded-xl border border-border bg-card">
      {events.map((r) => {
        const map = REF_CATEGORY[r.type];
        return (
          <li
            key={r.key}
            className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm"
          >
            <span>
              <span className="font-medium">{r.title}</span> · {fmtDateYear(r.start)}
              {r.end && ` – ${fmtDateYear(r.end)}`}
            </span>
            {map ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  void run(
                    () => ev.addRefEventToCalendar(r, map.category, map.days ?? null),
                    `Added to the calendar: ${r.title}`,
                  )
                }
              >
                Add to calendar
              </Button>
            ) : (
              <span className="text-xs text-muted-foreground">
                Add it in the calendar (no matching calendar type)
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// ---------------- Proposal: review → approve ----------------

function ProposalPanel({
  p,
  draft,
  data,
  onClose,
}: {
  p: Proposal;
  /** The approval record, or choices saved in an older draft (kept as the starting point). */
  draft?: Draft;
  data: EventData;
  onClose: () => void;
}) {
  const { m, actor, go } = useCc();
  const run = useEventsRun();
  const ref = data.ref!;
  const approved = draft?.status === "approved";
  // Everything is editable straight away; nothing is saved until Approve creates the project.
  const [local, setLocal] = useState<ev.ApprovalChoices>({
    owners: draft?.owners ?? {},
    excluded: draft?.excluded ?? {},
    lead_days: draft?.lead_days ?? 7,
  });
  const leave = useMemo(() => leaveByPerson(data.leave, m.people), [data.leave, m.people]);
  const lead = local.lead_days;
  const all = useMemo(() => p.stages.flatMap((s) => s.tasks), [p]);
  // A subtask is only created with its main task.
  const keep = useMemo(() => includedKeys(all, local.excluded), [all, local.excluded]);
  const included = (k: string) => (all.some((x) => x.key === k) ? keep.has(k) : !local.excluded[k]);
  const titleOf = (k: string) => all.find((x) => x.key === k)?.title ?? k;
  const inc = all.filter((t) => included(t.key));
  const ownerOf = (t: ProposedTask) =>
    t.key in local.owners ? local.owners[t.key] || null : t.defaultOwner;
  const scheduled = (t: ProposedTask) => {
    const owner = ownerOf(t);
    const lm = leaveMove(t, owner, leave);
    return {
      owner,
      due: lm?.due ?? t.due,
      leave: lm?.leave ?? null,
      // Event-day steps can't move: flag them so someone else can be assigned.
      eventDayLeave: !lm && isEventDay(t.when) && !!t.due && onLeave(leave, owner, t.due),
    };
  };
  const past = inc.filter((t) => {
    const d = scheduled(t).due;
    return !!d && d < m.now;
  }).length;
  const moved = inc.filter((t) => scheduled(t).leave).length;
  const msCount = p.stages.filter((s) => s.tasks.some((t) => included(t.key))).length;
  const nameOf = (id: string) => firstName(m.person(id)) || "The assignee";

  return (
    <Card className="mb-6 border-primary/40">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {approved ? "Approved" : "Review · nothing is created until you approve"}
          </p>
          <h2 className="font-display text-xl font-semibold">{p.name}</h2>
          <p className="text-sm text-muted-foreground">
            {p.wf.label} workflow · {plural(inc.length, "task")} · {plural(msCount, "milestone")}
            {past ? ` · ${past} already past their date (will show as Needs confirmation)` : ""}
            {moved ? ` · ${plural(moved, "deadline")} brought forward for leave` : ""}
          </p>
          {p.tier && (
            <p className="text-sm text-muted-foreground">
              {p.tier.label} · lead time {p.tier.leadText}
              {p.prepStart && ` → prep starts ${fmtDateYear(p.prepStart)}`}
            </p>
          )}
        </div>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-3">
        <div>
          <Label htmlFor="wf-lead">Activation lead (days before each stage's work starts)</Label>
          <input
            id="wf-lead"
            type="number"
            min={0}
            max={365}
            className={cn(fieldClass, "w-28")}
            defaultValue={lead}
            disabled={approved}
            onChange={(e) => {
              const v = Math.min(365, Math.max(0, Math.round(Number(e.target.value) || 0)));
              setLocal((x) => ({ ...x, lead_days: v }));
            }}
          />
        </div>
        {!approved && (
          <Button
            size="sm"
            disabled={!inc.length}
            onClick={() =>
              void run(async () => {
                const id = await ev.approveEvent(
                  actor,
                  ref,
                  p,
                  local,
                  m.data.myPersonId,
                  leave,
                  nameOf,
                );
                go({ tab: "projects", projectId: id });
              }, `Approved: ${p.name} created`)
            }
          >
            Approve & create project
          </Button>
        )}
        {approved && draft?.project_id && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => go({ tab: "projects", projectId: draft.project_id })}
          >
            Open the project →
          </Button>
        )}
      </div>
      {!approved && (
        <p className="mt-2 text-xs text-muted-foreground">
          Check the steps, owners and dates below. Approving creates the project with its milestones
          and tasks straight away.
        </p>
      )}

      <div className="mt-4 space-y-4">
        {p.stages.map((s) => {
          const activeFrom = s.workStart
            ? avoidClosure(toWeekday(addDays(s.workStart, -lead)))
            : null;
          return (
            <div key={s.index}>
              <h3 className="text-sm font-semibold">
                {s.name}
                {s.scope === "session"
                  ? " (once per session)"
                  : s.scope === "month"
                    ? " (once per month)"
                    : ""}
              </h3>
              <p className="text-xs text-muted-foreground">
                {s.workStart
                  ? `Work starts ${fmtDateYear(s.workStart)} · active from ${fmtDateYear(activeFrom)} (${activeFrom! > m.now ? "scheduled" : "active now"})`
                  : "No dated steps"}
              </p>
              <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
                {s.tasks.map((t) => {
                  const sc = scheduled(t);
                  return (
                    <li
                      key={t.key}
                      className={cn(
                        "grid grid-cols-1 gap-2 px-3 py-2 text-sm md:grid-cols-[auto_minmax(0,1fr)_200px] md:items-center",
                        !included(t.key) && "opacity-50",
                      )}
                    >
                      <input
                        type="checkbox"
                        aria-label={`Include ${t.title}`}
                        checked={included(t.key)}
                        disabled={approved || (!!t.parentKey && !included(t.parentKey))}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setLocal((x) => {
                            const excluded = { ...x.excluded };
                            // Ticking an office-closed day back in is remembered explicitly (false).
                            if (checked) {
                              if (t.closedDay) excluded[t.key] = false;
                              else delete excluded[t.key];
                            } else excluded[t.key] = true;
                            return { ...x, excluded };
                          });
                        }}
                      />
                      <div>
                        <div className="font-medium">{t.title}</div>
                        <div className="text-xs text-muted-foreground">
                          {sc.due ? fmtDateYear(sc.due) : "Date to confirm"} · {t.rule}
                          {t.comp && ` · ${ref.COMPS[t.comp] ?? t.comp}`}
                          {t.roleTitle
                            ? ` · role: ${t.roleTitle}`
                            : t.ownerRole
                              ? ` · owner in source: ${t.ownerRole}`
                              : " · no role yet"}{" "}
                          · {srcLabel(ref, t.src)}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {sc.due && sc.due < m.now && (
                            <Pill className="cc-tone-bad">Past · needs confirmation</Pill>
                          )}
                          {t.closedDay && (
                            <Pill className="bg-slate-200 text-slate-800">
                              Office closed on the day: left out (tick to include)
                            </Pill>
                          )}
                          {t.weekendFrom && (
                            <Pill className={cn("bg-slate-100 text-slate-800", WRAP)}>
                              {t.closedFor
                                ? `Office closed ${fmtDate(t.weekendFrom)}: moved to the last working day before`
                                : `Moved off the weekend (${fmtDate(t.weekendFrom)})`}
                            </Pill>
                          )}
                          {sc.leave && t.due && (
                            <Pill className={cn("cc-tone-mgmt", WRAP)}>
                              Brought forward from {fmtDate(t.due)}:{" "}
                              {leaveText(nameOf(sc.owner!), sc.leave)}
                            </Pill>
                          )}
                          {sc.eventDayLeave && (
                            <Pill className={cn("cc-tone-bad", WRAP)}>
                              {nameOf(sc.owner!)} is on approved leave on the event day: assign
                              someone else
                            </Pill>
                          )}
                          {t.subtasks > 0 && (
                            <Pill className={cn("cc-tone-progress", WRAP)}>
                              Main task · {t.subtasks} step{t.subtasks === 1 ? "" : "s"} · done when
                              they're all done
                            </Pill>
                          )}
                          {t.parentKey && (
                            <Pill className={cn("bg-slate-100 text-slate-800", WRAP)}>
                              Step of: {titleOf(t.parentKey)}
                            </Pill>
                          )}
                          {t.gate && <Pill className="cc-tone-progress">Gate: {t.gate}</Pill>}
                          {t.needs.map((g) => (
                            <Pill key={g} className={cn("bg-slate-200 text-slate-700", WRAP)}>
                              🔒 Waits for confirmation:{" "}
                              {p.wf.gates?.find((x) => x.id === g)?.name ?? g}
                            </Pill>
                          ))}
                          {t.after.length > 0 && (
                            <Pill
                              className={cn("border border-border text-muted-foreground", WRAP)}
                            >
                              After:{" "}
                              {t.after
                                .map((k) => all.find((x) => x.key === k)?.title ?? k)
                                .join(", ")}
                            </Pill>
                          )}
                        </div>
                        {t.subtasks > 0 && (
                          // Its steps as bullets: who does each part. The main task's holder's own steps
                          // wait until everyone else's steps are done.
                          <ul
                            className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs text-muted-foreground"
                            aria-label={`Steps of ${t.title}`}
                          >
                            {all
                              .filter((x) => x.parentKey === t.key)
                              .map((x) => {
                                const who = ownerOf(x);
                                const mine = !!who && who === ownerOf(t);
                                return (
                                  <li
                                    key={x.key}
                                    className={cn(!included(x.key) && "line-through")}
                                  >
                                    <span className="text-foreground/80">{x.title}</span> ·{" "}
                                    {who ? nameOf(who) : "unassigned"}
                                    {mine ? " · after everyone else's steps" : ""}
                                  </li>
                                );
                              })}
                          </ul>
                        )}
                      </div>
                      <select
                        className={cn(compactFieldClass, "w-full")}
                        aria-label={`Assign ${t.title}`}
                        disabled={approved}
                        value={t.key in local.owners ? local.owners[t.key] || "none" : "role"}
                        onChange={(e) => {
                          const v = e.target.value;
                          setLocal((x) => {
                            const owners = { ...x.owners };
                            // "role" = follow the step's role; "none" = leave unassigned; else a person.
                            if (v === "role") delete owners[t.key];
                            else owners[t.key] = v === "none" ? "" : v;
                            return { ...x, owners };
                          });
                        }}
                      >
                        <option value="role">
                          {t.defaultOwner
                            ? `${m.person(t.defaultOwner)?.name ?? "Someone"} (${t.roleTitle})`
                            : t.roleTitle
                              ? `No one in ${t.roleTitle}`
                              : "Unassigned (no role)"}
                        </option>
                        <option value="none">Leave unassigned</option>
                        {m.people.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.name}
                          </option>
                        ))}
                      </select>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

// ---------------- Reference views ----------------

function TypesAndTiers({ data }: { data: EventData }) {
  const ref = data.ref!;
  const run = useEventsRun();
  return (
    <div>
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
        {Object.entries(ref.TIERS).map(([id, t]) => (
          <Card key={id}>
            <div className="font-semibold">{t.label}</div>
            <div className="text-sm">Lead time: {t.leadText}</div>
            {t.rule && <p className="mt-1 text-xs text-muted-foreground">{t.rule}</p>}
            <p className="mt-1 text-xs text-muted-foreground">
              {ref.ETYPES.filter((e) => tierOf(ref, data.settings, e.id) === id)
                .map((e) => e.label)
                .join(", ") || "No types"}
            </p>
          </Card>
        ))}
      </div>
      <div className="mt-4 overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              {["Event type", "Tier", "Workflow", "Notes"].map((h) => (
                <th key={h} className="px-3 py-2 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {ref.ETYPES.map((e) => {
              const current = tierOf(ref, data.settings, e.id);
              const editable = !e.tier || data.settings.tiers[e.id] !== undefined;
              return (
                <tr key={e.id}>
                  <td className="px-3 py-2 font-medium">{e.label}</td>
                  <td className="px-3 py-2">
                    {editable ? (
                      <select
                        className={compactFieldClass}
                        value={current ?? ""}
                        aria-label={`Tier for ${e.label}`}
                        onChange={(x) => {
                          const tiers = { ...data.settings.tiers };
                          if (x.target.value) tiers[e.id] = x.target.value;
                          else delete tiers[e.id];
                          void run(
                            () => ev.saveEventSettings({ ...data.settings, tiers }),
                            x.target.value ? "Tier set" : "Back to Needs review",
                          );
                        }}
                      >
                        <option value="">Needs review</option>
                        {Object.entries(ref.TIERS).map(([id, t]) => (
                          <option key={id} value={id}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      ref.TIERS[current ?? ""]?.label
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {noWorkflowNeeded(data.settings, e.id) ? (
                      <span className="text-muted-foreground">Not needed</span>
                    ) : e.wf ? (
                      ref.WF[e.wf]?.label
                    ) : (
                      <span className="text-muted-foreground">None yet</span>
                    )}
                    <label className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                      <input
                        type="checkbox"
                        aria-label={`No workflow needed for ${e.label}`}
                        checked={noWorkflowNeeded(data.settings, e.id)}
                        onChange={(x) => {
                          const set = new Set(data.settings.noWorkflow ?? []);
                          if (x.target.checked) set.add(e.id);
                          else set.delete(e.id);
                          void run(
                            () => ev.saveEventSettings({ ...data.settings, noWorkflow: [...set] }),
                            x.target.checked
                              ? `${e.label}: no workflow needed`
                              : `${e.label}: workflow needed again`,
                          );
                        }}
                      />
                      No workflow needed
                    </label>
                  </td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">{e.info}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
