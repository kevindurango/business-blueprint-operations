// The Marketing calendar: month, week, day, list and board views of content by publish date, with filters,
// drag-and-drop rescheduling (and moving between stages on the board), and event workflow content alongside.
import { patchContent } from "@/lib/marketing/data";
import { confirmAction } from "@/components/ConfirmHost";
import { useEffect, useMemo, useState, type DragEvent } from "react";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { addDays, fmtDate, plural, today } from "@/lib/cc/dates";
import { compactFieldClass } from "@/components/cc/bits";
import {
  archive,
  canCreate,
  canEdit,
  canSchedule,
  canSubmitVideo,
  planFromTask,
  PRIORITIES,
  setStatus,
  statusOf,
  STATUSES,
  submitForReview,
  unschedule,
  updateContent,
  useEventContent,
  type MkContent,
  type MkData,
  type MkEventTask,
  type MkStatus,
} from "@/lib/marketing/data";
import { useMkRun } from "./ContentPanel";
import {
  firstName,
  initials,
  isOverdue,
  monthGrid,
  monthLabel,
  MkStatusPill,
  overdueText,
  PlatformChips,
  PRIORITY_TONE,
  shiftMonth,
  weekOf,
  whenText,
  fmtClock,
} from "./parts";

export type CalView = "month" | "week" | "day" | "list" | "board";
const VIEWS: [CalView, string][] = [
  ["month", "Month"],
  ["week", "Week"],
  ["day", "Day"],
  ["list", "List"],
  ["board", "Board"],
];
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const COMPONENT_LABEL: Record<string, string> = {
  SOC: "Social",
  EML: "Email",
  GFX: "Graphics",
  REC: "Video",
};
const PRIORITY_RANK: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

export interface Filters {
  person: string;
  status: string;
  platform: string;
  campaign: string;
  type: string;
  q: string;
}
const NO_FILTERS: Filters = { person: "", status: "", platform: "", campaign: "", type: "", q: "" };

export function applyFilters(d: MkData, list: MkContent[], f: Filters) {
  const q = f.q.trim().toLowerCase();
  return list.filter((c) => {
    if (f.status ? c.status !== f.status : c.status === "archived") return false;
    if (
      f.person &&
      c.assignee_id !== f.person &&
      !(d.collaboratorsOf.get(c.id) ?? []).includes(f.person)
    )
      return false;
    if (f.platform && !(d.platformsOf.get(c.id) ?? []).includes(f.platform)) return false;
    if (f.campaign && (f.campaign === "none" ? c.campaign_id : c.campaign_id !== f.campaign))
      return false;
    if (f.type && c.content_type !== f.type) return false;
    if (q) {
      const camp = d.campaigns.find((x) => x.id === c.campaign_id)?.name ?? "";
      const who = d.people.find((p) => p.id === c.assignee_id)?.name ?? "";
      const plats = (d.platformsOf.get(c.id) ?? []).join(" ");
      if (
        ![c.title, c.description, c.caption, camp, who, plats, c.content_type]
          .join(" ")
          .toLowerCase()
          .includes(q)
      )
        return false;
    }
    return true;
  });
}

export function MarketingCalendar({
  d,
  onOpen,
  onCreate,
  campaignId,
  hideCreate,
  onExternalDrop,
}: {
  d: MkData;
  onOpen: (id: string) => void;
  onCreate: (defaults: {
    publish_date?: string | null;
    campaign_id?: string | null;
    plan?: boolean;
  }) => void;
  /** On a campaign's page: only its content, no campaign filter. */
  campaignId?: string;
  /** The Schedule view has its own queue: no "New content" button. */
  hideCreate?: boolean;
  /** A card dragged in from the "Ready to schedule" queue was dropped on a day. */
  onExternalDrop?: (id: string, date: string) => void;
}) {
  const run = useMkRun();
  const [view, setView] = useState<CalView>("month");
  const [anchor, setAnchor] = useState(today());
  const [f, setF] = useState<Filters>(
    campaignId ? { ...NO_FILTERS, campaign: campaignId } : NO_FILTERS,
  );
  const [showEvents, setShowEvents] = useState(!campaignId);
  const [sort, setSort] = useState<"publish" | "due" | "priority" | "updated" | "created">(
    "publish",
  );
  // Phones start on the list: a seven-column month is too tight to read.
  useEffect(() => {
    if (window.matchMedia?.("(max-width: 640px)").matches) setView("list");
  }, []);

  const ym = anchor.slice(0, 7);
  const range = useMemo(() => {
    if (view === "month") {
      const g = monthGrid(ym);
      return [g[0], g[g.length - 1]] as const;
    }
    if (view === "week") {
      const w = weekOf(anchor);
      return [w[0], w[6]] as const;
    }
    if (view === "day") return [anchor, anchor] as const;
    return [addDays(today(), -60), addDays(today(), 365)] as const;
  }, [view, anchor, ym]);
  const events = useEventContent(range[0], range[1], showEvents && !campaignId);
  const eventsByDay = useMemo(() => {
    const m = new Map<string, MkEventTask[]>();
    for (const t of events.data ?? []) if (!t.planned) m.set(t.due, [...(m.get(t.due) ?? []), t]);
    return m;
  }, [events.data]);

  const shown = useMemo(() => applyFilters(d, d.content, f), [d, f]);
  const byDay = useMemo(() => {
    const m = new Map<string, MkContent[]>();
    for (const c of shown)
      if (c.publish_date) m.set(c.publish_date, [...(m.get(c.publish_date) ?? []), c]);
    for (const xs of m.values())
      xs.sort(
        (a, b) =>
          (a.publish_time ?? "99").localeCompare(b.publish_time ?? "99") ||
          a.title.localeCompare(b.title),
      );
    return m;
  }, [shown]);
  // Videos waiting to be scheduled live in the Schedule queue, not here.
  // Uploaded videos without a date are in the scheduler's queue or with an editor for changes, not "planning".
  const undated = shown.filter(
    (c) =>
      !c.publish_date &&
      c.status !== "ready_to_schedule" &&
      !(c.uploaded_by && c.status === "revisions_required"),
  );

  const move = (dir: number) => {
    if (view === "month") setAnchor(`${shiftMonth(ym, dir)}-01`);
    else if (view === "week") setAnchor(addDays(anchor, 7 * dir));
    else setAnchor(addDays(anchor, dir));
  };
  const title =
    view === "month"
      ? monthLabel(ym)
      : view === "week"
        ? `${fmtDate(weekOf(anchor)[0])} – ${fmtDate(weekOf(anchor)[6])} ${anchor.slice(0, 4)}`
        : view === "day"
          ? `${fmtDate(anchor)} ${anchor.slice(0, 4)}`
          : view === "list"
            ? "All content"
            : "By stage";

  // Drag a piece onto a day to reschedule it.
  const onDropDay = (date: string) => (e: DragEvent) => {
    e.preventDefault();
    const queued = e.dataTransfer.getData("text/mk-queue");
    if (queued) return void onExternalDrop?.(queued, date);
    const id = e.dataTransfer.getData("text/mk-id");
    const c = d.content.find((x) => x.id === id);
    if (!c || c.publish_date === date) return;
    // A video waiting to be scheduled gets its date through the schedule drawer (with platforms and caption).
    if (c.status === "ready_to_schedule")
      return void (onExternalDrop ? onExternalDrop(c.id, date) : onOpen(c.id));
    if (!canEdit(d, c))
      return void toast.error(
        "Only its assignee, creator, collaborators or a manager can reschedule it.",
      );
    void run(() => updateContent(c.id, { publish_date: date }), `Moved to ${fmtDate(date)}`, {
      patch: patchContent(c.id, { publish_date: date }),
    });
  };
  // Drag a card onto a stage on the board.
  const onDropStatus = (to: MkStatus) => (e: DragEvent) => {
    e.preventDefault();
    const c = d.content.find((x) => x.id === e.dataTransfer.getData("text/mk-id"));
    if (!c || c.status === to) return;
    if (to === "ready_to_schedule")
      return c.status === "scheduled" && canSchedule(d)
        ? void confirmAction({
            title: "Move it back to Ready to schedule?",
            description:
              "Its publish date and time are cleared. The caption and platforms are kept.",
            confirm: "Move back",
          }).then((yes) => yes && void run(() => unschedule(c.id), "Back in Ready to schedule"))
        : void toast("Only scheduled videos can go back to Ready to schedule.");
    if (to === "scheduled" && c.status === "ready_to_schedule") {
      onOpen(c.id);
      return void toast("Set the date and platforms, then Schedule Content.");
    }
    if (to === "internal_review")
      return void run(() => submitForReview(c.id), "Submitted for review");
    if (to === "approved" && c.status === "scheduled")
      return void run(() => setStatus(c.id, to), "Back to approved", {
        patch: patchContent(c.id, { status: to }),
      });
    if (to === "revisions_required" && c.uploaded_by) {
      onOpen(c.id);
      return void toast("Use Request Changes to send the video back to its editor.");
    }
    if (to === "approved" || to === "revisions_required" || to === "published") {
      onOpen(c.id);
      return void toast(
        to === "published"
          ? "Use Mark as published to record when it went out."
          : "Review it here: approve, or request revisions with feedback.",
      );
    }
    if (to === "archived") return void run(() => archive(c.id), "Archived");
    void run(() => setStatus(c.id, to), `Moved to ${statusOf(to).label}`, {
      patch: patchContent(c.id, { status: to }),
    });
  };

  const chip = (c: MkContent, compact = false) => {
    const late = isOverdue(c);
    return (
      <button
        key={c.id}
        type="button"
        draggable={canEdit(d, c)}
        onClick={() => onOpen(c.id)}
        onDragStart={(e) => {
          e.dataTransfer.setData("text/mk-id", c.id);
          e.dataTransfer.effectAllowed = "move";
        }}
        title={`${c.title} · ${statusOf(c.status).label}${late ? ` · ${overdueText(c)}` : ""}`}
        className={cn(
          "block w-full min-w-0 rounded-md border-l-4 bg-card px-1.5 py-1 text-left text-xs shadow-sm ring-1 ring-border transition hover:ring-primary/50",
          late && "ring-2 ring-[var(--bb-orange-deep)]",
          c.status === "published" && "opacity-75",
        )}
        style={{ borderLeftColor: statusOf(c.status).dot }}
      >
        <span className="block truncate font-medium">
          {c.publish_time ? `${fmtClock(c.publish_time)} · ` : ""}
          {c.title}
        </span>
        {!compact && (
          <span className="mt-0.5 flex min-w-0 items-center gap-1">
            <PlatformChips ids={d.platformsOf.get(c.id) ?? []} d={d} short />
            {c.assignee_id && (
              <span className="ml-auto shrink-0 rounded-full bg-muted px-1 text-[10px] font-semibold">
                {initials(firstName(d, c.assignee_id))}
              </span>
            )}
          </span>
        )}
      </button>
    );
  };
  const eventChip = (t: MkEventTask) => (
    <div
      key={t.id}
      className="flex min-w-0 items-center gap-1 rounded-md border border-dashed border-[var(--bb-blue)]/50 px-1.5 py-1 text-[11px] text-muted-foreground"
      title={`From the ${t.project_name ?? "event"} workflow · ${t.person_name ?? "unassigned"}`}
    >
      <span className="truncate">
        {COMPONENT_LABEL[t.component] ?? t.component}: {t.title}
      </span>
      {canCreate(d) && (
        <button
          type="button"
          className="ml-auto shrink-0 font-semibold text-primary hover:underline"
          onClick={() =>
            void run(
              async () => onOpen(await planFromTask(t.id)),
              "Added to the Marketing calendar",
            )
          }
        >
          Plan
        </button>
      )}
    </div>
  );

  const select = (k: keyof Filters, label: string, opts: [string, string][]) => (
    <select
      aria-label={label}
      className={cn(compactFieldClass, "max-w-[11rem]")}
      value={f[k]}
      onChange={(e) => setF({ ...f, [k]: e.target.value })}
    >
      <option value="">{label}</option>
      {opts.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
  const types = [...new Set(d.content.map((c) => c.content_type).filter(Boolean))].sort();
  const active = Object.entries(f).filter(
    ([k, v]) => v && !(campaignId && k === "campaign"),
  ).length;

  return (
    <div className="min-w-0">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div
          className="flex rounded-full border border-border bg-card p-0.5"
          role="group"
          aria-label="Calendar view"
        >
          {VIEWS.map(([v, l]) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={cn(
                "rounded-full px-3 py-1 text-sm font-medium",
                view === v
                  ? "bg-[var(--bb-navy)] text-white"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {l}
            </button>
          ))}
        </div>
        {(view === "month" || view === "week" || view === "day") && (
          <div className="flex items-center gap-1">
            <Button
              size="icon"
              variant="outline"
              className="size-8 rounded-full"
              aria-label="Previous"
              onClick={() => move(-1)}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="rounded-full"
              onClick={() => setAnchor(today())}
            >
              Today
            </Button>
            <Button
              size="icon"
              variant="outline"
              className="size-8 rounded-full"
              aria-label="Next"
              onClick={() => move(1)}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        )}
        <h2 className="bb-heading rounded-full bg-card px-3 py-0.5 text-xl shadow-sm">{title}</h2>
        {!hideCreate && (canSubmitVideo(d) || canCreate(d)) && (
          <div className="ml-auto flex gap-2">
            {/* Managers can also plan a post without a video (the full form). */}
            {canSubmitVideo(d) && canCreate(d) && (
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  onCreate({
                    publish_date: view === "day" ? anchor : null,
                    campaign_id: campaignId ?? null,
                    plan: true,
                  })
                }
              >
                Plan a post
              </Button>
            )}
            <Button
              data-shortcut-new
              size="sm"
              onClick={() =>
                onCreate({
                  publish_date: view === "day" ? anchor : null,
                  campaign_id: campaignId ?? null,
                })
              }
            >
              <Plus className="size-4" /> New content
            </Button>
          </div>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            aria-label="Search content"
            className={cn(compactFieldClass, "w-44 pl-7")}
            placeholder="Search"
            value={f.q}
            onChange={(e) => setF({ ...f, q: e.target.value })}
          />
        </label>
        {select(
          "person",
          "Anyone",
          d.people
            .filter(
              (p) =>
                d.members.some((m) => m.person_id === p.id) ||
                d.content.some((c) => c.assignee_id === p.id),
            )
            .map((p) => [p.id, p.name]),
        )}
        {select(
          "status",
          "Any stage",
          STATUSES.map((s) => [s.id, s.label]),
        )}
        {select(
          "platform",
          "Any platform",
          d.platforms.map((p) => [p.id, p.label]),
        )}
        {!campaignId &&
          select("campaign", "Any campaign", [
            ["none", "No campaign"],
            ...d.campaigns.map((c) => [c.id, c.name] as [string, string]),
          ])}
        {select(
          "type",
          "Any type",
          types.map((t) => [t, t]),
        )}
        {active > 0 && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setF(campaignId ? { ...NO_FILTERS, campaign: campaignId } : NO_FILTERS)}
          >
            Clear filters
          </Button>
        )}
        {!campaignId && (
          <label className="ml-auto flex items-center gap-1.5 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={showEvents}
              onChange={(e) => setShowEvents(e.target.checked)}
            />{" "}
            Event workflow content
          </label>
        )}
      </div>
      <Legend />

      {view === "month" && (
        <div className="mt-3 overflow-x-auto rounded-2xl bg-card p-2 shadow-[0_6px_18px_rgba(0,37,76,0.06)]">
          <div className="grid min-w-[700px] grid-cols-7 gap-px">
            {DOW.map((x) => (
              <div
                key={x}
                className="px-1 pb-1 text-center text-xs font-semibold text-muted-foreground"
              >
                {x}
              </div>
            ))}
            {monthGrid(ym).map((date) => {
              const items = byDay.get(date) ?? [];
              const ev = showEvents ? (eventsByDay.get(date) ?? []) : [];
              const out = date.slice(0, 7) !== ym;
              return (
                <div
                  key={date}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={onDropDay(date)}
                  data-date={date}
                  className={cn(
                    "min-h-28 rounded-lg border border-border p-1",
                    out && "bg-muted/40",
                    date === today() && "border-[var(--bb-aqua)] border-2",
                  )}
                >
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      className={cn("text-xs font-semibold", out ? "text-muted-foreground" : "")}
                      onClick={() => {
                        setAnchor(date);
                        setView("day");
                      }}
                    >
                      {Number(date.slice(8))}
                    </button>
                    {canCreate(d) && (
                      <button
                        type="button"
                        aria-label={`New content on ${fmtDate(date)}`}
                        className="rounded px-1 text-muted-foreground opacity-50 hover:opacity-100"
                        onClick={() =>
                          onCreate({
                            publish_date: date,
                            campaign_id: campaignId ?? null,
                            plan: true,
                          })
                        }
                      >
                        +
                      </button>
                    )}
                  </div>
                  <div className="mt-1 space-y-1">
                    {items.slice(0, 3).map((c) => chip(c, true))}
                    {items.length > 3 && (
                      <button
                        type="button"
                        className="text-[11px] font-semibold text-primary"
                        onClick={() => {
                          setAnchor(date);
                          setView("day");
                        }}
                      >
                        +{items.length - 3} more
                      </button>
                    )}
                    {/* Event workflow items stay in the background: shown on empty days, counted on busy ones. */}
                    {!items.length && ev.slice(0, 2).map(eventChip)}
                    {ev.length > (items.length ? 0 : 2) && (
                      <button
                        type="button"
                        className="block text-[11px] text-muted-foreground hover:text-primary"
                        onClick={() => {
                          setAnchor(date);
                          setView("day");
                        }}
                      >
                        +{ev.length - (items.length ? 0 : 2)} from event workflows
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {view === "week" && (
        <div className="mt-3 overflow-x-auto rounded-2xl bg-card p-2 shadow-[0_6px_18px_rgba(0,37,76,0.06)]">
          <div className="grid min-w-[760px] grid-cols-7 gap-2">
            {weekOf(anchor).map((date, i) => (
              <div
                key={date}
                onDragOver={(e) => e.preventDefault()}
                onDrop={onDropDay(date)}
                data-date={date}
                className={cn(
                  "min-h-72 rounded-lg border border-border p-1.5",
                  date === today() && "border-2 border-[var(--bb-aqua)]",
                )}
              >
                <button
                  type="button"
                  className="mb-1.5 text-left text-xs font-semibold"
                  onClick={() => {
                    setAnchor(date);
                    setView("day");
                  }}
                >
                  {DOW[i]} {Number(date.slice(8))}
                </button>
                <div className="space-y-1.5">
                  {(byDay.get(date) ?? []).map((c) => chip(c))}
                  {(showEvents ? (eventsByDay.get(date) ?? []) : []).map(eventChip)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {view === "day" && (
        <div
          className="mt-3 space-y-2"
          onDragOver={(e) => e.preventDefault()}
          onDrop={onDropDay(anchor)}
        >
          {(byDay.get(anchor) ?? []).map((c) => (
            <Row key={c.id} d={d} c={c} onOpen={onOpen} />
          ))}
          {(showEvents ? (eventsByDay.get(anchor) ?? []) : []).map(eventChip)}
          {!(byDay.get(anchor) ?? []).length && !(eventsByDay.get(anchor) ?? []).length && (
            <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
              Nothing planned for this day.
            </p>
          )}
        </div>
      )}

      {view === "list" && (
        <ListView
          d={d}
          items={shown}
          sort={sort}
          setSort={setSort}
          onOpen={onOpen}
          events={
            showEvents ? (events.data ?? []).filter((t) => !t.planned && t.due >= today()) : []
          }
          eventChip={eventChip}
        />
      )}

      {view === "board" && (
        <div className="mt-3 overflow-x-auto pb-2">
          <div className="flex gap-3">
            {STATUSES.filter((s) => s.id !== "archived" || f.status === "archived").map((s) => {
              const items = shown.filter((c) => c.status === s.id);
              return (
                <div
                  key={s.id}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={onDropStatus(s.id)}
                  className="w-64 shrink-0 rounded-xl bg-muted/50 p-2"
                >
                  <div className="mb-2 flex items-center gap-2 px-1 text-sm font-semibold">
                    <span className="size-2.5 rounded-full" style={{ background: s.dot }} />{" "}
                    {s.label}
                    <span className="ml-auto text-xs text-muted-foreground">{items.length}</span>
                  </div>
                  <div className="space-y-2">
                    {items.map((c) => (
                      <div key={c.id}>
                        {chip(c)}
                        <div className="px-1 pt-0.5 text-[11px] text-muted-foreground">
                          {whenText(c)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Drag cards between stages. Approving, requesting revisions and publishing open the
            piece, so feedback and the publish date are recorded.
          </p>
        </div>
      )}

      {undated.length > 0 && (view === "month" || view === "week" || view === "day") && (
        <div className="mt-4">
          <h3 className="mb-2 text-sm font-semibold">No publish date yet ({undated.length})</h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {undated.map((c) => chip(c))}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">Drag one onto a day to schedule it.</p>
        </div>
      )}
    </div>
  );
}

function Legend() {
  return (
    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
      {STATUSES.filter((s) => s.id !== "archived").map((s) => (
        <span key={s.id} className="inline-flex items-center gap-1">
          <span className="size-2 rounded-full" style={{ background: s.dot }} />
          {s.label}
        </span>
      ))}
      <span className="inline-flex items-center gap-1">
        <span className="size-2.5 rounded-sm ring-2 ring-[var(--bb-orange-deep)]" />
        Overdue
      </span>
      <span className="inline-flex items-center gap-1">
        <span className="h-2.5 w-4 rounded-sm border border-dashed border-[var(--bb-blue)]" />
        From an event workflow
      </span>
    </div>
  );
}

export function Row({
  d,
  c,
  onOpen,
  extra,
}: {
  d: MkData;
  c: MkContent;
  onOpen: (id: string) => void;
  extra?: React.ReactNode;
}) {
  const late = isOverdue(c);
  const camp = d.campaigns.find((x) => x.id === c.campaign_id);
  return (
    <button
      type="button"
      onClick={() => onOpen(c.id)}
      className={cn(
        "flex w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border-l-4 bg-card px-3 py-2.5 text-left shadow-sm ring-1 ring-border hover:ring-primary/50",
        late && "ring-2 ring-[var(--bb-orange-deep)]",
      )}
      style={{ borderLeftColor: statusOf(c.status).dot }}
    >
      <span className="min-w-0 flex-[1_1_14rem]">
        <span className="block truncate font-medium">{c.title}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {whenText(c)}
          {camp ? ` · ${camp.name}` : ""}
          {c.content_type ? ` · ${c.content_type}` : ""}
          {late ? ` · ${overdueText(c)}` : ""}
        </span>
      </span>
      <PlatformChips ids={d.platformsOf.get(c.id) ?? []} d={d} />
      {c.priority !== "medium" && (
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-[11px] font-semibold",
            PRIORITY_TONE[c.priority],
          )}
        >
          {PRIORITIES.find((p) => p.id === c.priority)?.label}
        </span>
      )}
      <span className="text-xs text-muted-foreground">
        {firstName(d, c.assignee_id) ?? "Unassigned"}
      </span>
      <MkStatusPill status={c.status} />
      {extra}
    </button>
  );
}

function ListView({
  d,
  items,
  sort,
  setSort,
  onOpen,
  events,
  eventChip,
}: {
  d: MkData;
  items: MkContent[];
  sort: "publish" | "due" | "priority" | "updated" | "created";
  setSort: (s: "publish" | "due" | "priority" | "updated" | "created") => void;
  onOpen: (id: string) => void;
  events: MkEventTask[];
  eventChip: (t: MkEventTask) => React.ReactNode;
}) {
  const sorted = [...items].sort((a, b) => {
    if (sort === "publish")
      return (
        (a.publish_date ?? "9999").localeCompare(b.publish_date ?? "9999") ||
        (a.publish_time ?? "").localeCompare(b.publish_time ?? "")
      );
    if (sort === "due") return (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999");
    if (sort === "priority")
      return (
        PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
        (a.publish_date ?? "9999").localeCompare(b.publish_date ?? "9999")
      );
    if (sort === "updated") return b.updated_at.localeCompare(a.updated_at);
    return b.created_at.localeCompare(a.created_at);
  });
  return (
    <div className="mt-3">
      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        Sort
        <select
          aria-label="Sort"
          className={compactFieldClass}
          value={sort}
          onChange={(e) => setSort(e.target.value as typeof sort)}
        >
          <option value="publish">Publish date</option>
          <option value="due">Due date</option>
          <option value="priority">Priority</option>
          <option value="updated">Recently updated</option>
          <option value="created">Recently created</option>
        </select>
        <span className="ml-auto">{plural(items.length, "piece")}</span>
      </label>
      <div className="mt-2 space-y-2">
        {sorted.map((c) => (
          <Row key={c.id} d={d} c={c} onOpen={onOpen} />
        ))}
        {!sorted.length && (
          <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
            No content matches.
          </p>
        )}
      </div>
      {events.length > 0 && (
        <div className="mt-5">
          <h3 className="mb-2 text-sm font-semibold">
            Coming up from event workflows ({events.length})
          </h3>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {events.slice(0, 60).map(eventChip)}
          </div>
        </div>
      )}
    </div>
  );
}
