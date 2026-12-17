import { CalendarDays, Loader2 } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { createModel } from "@/lib/cc/compute";
import { useCcData, useRefresh } from "@/lib/cc/data";
import { useEventSync, useSyncRunning } from "@/lib/cc/use-event-sync";
import { ContentSkeleton, Empty, LoadingPage } from "./bits";
import { BulkBar, SelectionProvider } from "./Bulk";
import { SearchButton } from "./Search";
import { Shortcuts } from "./Shortcuts";
import { HeroSlotProvider, useHeroSlot } from "./Hero";
import { CcProvider, type AdminTab, type Nav } from "./context";
import { FutureWork, Overview, PeopleView, Workload } from "./AdminViews";
import { useLeaveAdmin } from "@/lib/leave";
import { useMeetings } from "@/lib/cc/meetings";
import { closeTip, PageTip, PageTipButton } from "./PageTips";
import type { MkPart } from "@/components/marketing/MarketingView";
import { AccountMenu } from "@/components/CalendarTopBar";
import { NotificationBell } from "@/components/marketing/NotificationBell";
import { useMarketingCounts, useMarketingLevel } from "@/lib/marketing/level";
import {
  CC_SECTIONS,
  SidebarLayout,
  useSidebarPref,
  sectionOf,
  type CcPatch,
} from "@/components/AppSidebar";
import { eventsWaiting, roleInfo, useEventData } from "@/lib/cc/events";

const NAV_KEY = "cc.nav";
const DEFAULT_NAV: Nav = {
  mode: "admin",
  tab: "overview",
  personId: null,
  projectId: null,
  previewId: null,
  teamTab: "mine",
};

function loadNav(): Nav {
  try {
    const raw = localStorage.getItem(NAV_KEY);
    const saved = raw ? { ...DEFAULT_NAV, ...(JSON.parse(raw) as Partial<Nav>) } : DEFAULT_NAV;
    // A page that no longer exists opens Home instead.
    return sectionOf(saved.tab) ? saved : { ...saved, tab: DEFAULT_NAV.tab };
  } catch {
    return DEFAULT_NAV;
  }
}

// Each page is downloaded the first time it's opened, so opening the Command Centre doesn't load every screen.
const ProjectsView = lazy(() => import("./Projects").then((m) => ({ default: m.ProjectsView })));
const EventsView = lazy(() => import("./Events").then((m) => ({ default: m.EventsView })));
const TeamList = lazy(() => import("./TeamList").then((m) => ({ default: m.TeamList })));
const RolesView = lazy(() => import("./Roles").then((m) => ({ default: m.RolesView })));
const RecurringView = lazy(() => import("./Recurring").then((m) => ({ default: m.RecurringView })));
const MeetingsView = lazy(() => import("./Meetings").then((m) => ({ default: m.MeetingsView })));
const LeaveView = lazy(() => import("./LeaveView").then((m) => ({ default: m.LeaveView })));
const TeamView = lazy(() => import("./TeamView").then((m) => ({ default: m.TeamView })));
const MarketingView = lazy(() =>
  import("@/components/marketing/MarketingView").then((m) => ({ default: m.MarketingView })),
);
const PageLoading = () => <ContentSkeleton />;

/** Sub-tabs grouped by job: Marketing reads Upload → Schedule → Revisions, then Calendar and Approvals, with its
 *  setup pages (Campaigns, Access) on the right. Other sections are a single group. */
const SUBTAB_GROUPS: Partial<Record<(typeof CC_SECTIONS)[number]["id"], AdminTab[][]>> = {
  marketing: [
    ["mk-submissions", "mk-schedule", "mk-revisions"],
    ["mk-calendar", "mk-approvals"],
    ["mk-campaigns", "mk-access"],
  ],
};
function subTabGroups(sec: (typeof CC_SECTIONS)[number]) {
  const groups = SUBTAB_GROUPS[sec.id];
  if (!groups) return [sec.items];
  const byId = new Map(sec.items.map((it) => [it[0], it]));
  const out = groups.map((g) => g.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])));
  // Anything not listed stays visible in the first group.
  const listed = new Set(groups.flat());
  out[0] = [...out[0], ...sec.items.filter(([id]) => !listed.has(id))];
  return out.filter((g) => g.length);
}

export function CommandCentre() {
  const auth = useAuth();
  const signedIn = !!auth.session;
  const query = useCcData(signedIn);
  const refresh = useRefresh();
  // Keep event projects in step with the calendar (automatic tasks, moved and cancelled events).
  useEventSync(
    query.data?.isAdmin ? { isAdmin: true, byLabel: query.data.byLabel, onBehalfOf: null } : null,
  );
  const syncing = useSyncRunning();
  const mkLevel = useMarketingLevel(signedIn).data;
  const mkCounts = useMarketingCounts(mkLevel === "manager" || mkLevel === "scheduler");
  const [nav, setNav] = useState<Nav>(DEFAULT_NAV);
  const [sidebarOn, setSidebarOn] = useSidebarPref();
  const sidebar = { on: sidebarOn, set: setSidebarOn };
  useEffect(() => setNav(loadNav()), []);
  // The browser tab names the page you're on ("Schedule · Marketing · Business Blueprint").
  useEffect(() => {
    const sec = sectionOf(nav.tab);
    const page = sec?.items.find(([id]) => id === nav.tab)?.[1];
    const team = {
      mine: "My work",
      team: "Projects",
      meetings: "Meetings",
      marketing: "Marketing",
    }[nav.teamTab ?? "mine"];
    document.title =
      nav.mode === "team"
        ? `${team} · Business Blueprint`
        : `${[page, sec && page !== sec.label ? sec.label : null].filter(Boolean).join(" · ") || "Command Centre"} · Business Blueprint`;
  }, [nav.mode, nav.tab, nav.teamTab]);
  // A tip opened on one page closes when you move to another.
  useEffect(() => closeTip(), [nav.tab, nav.mode]);
  const go = useCallback((patch: Partial<Nav>) => {
    setNav((n) => {
      const next = { ...n, ...patch };
      if (patch.tab && patch.tab !== n.tab && !("projectId" in patch)) next.projectId = null;
      if (patch.tab && !("eventKey" in patch)) next.eventKey = null;
      try {
        localStorage.setItem(NAV_KEY, JSON.stringify(next));
      } catch {
        /* per-viewer convenience only */
      }
      return next;
    });
    window.scrollTo({ top: 0 });
  }, []);
  const goTab = useCallback((tab: AdminTab) => go({ mode: "admin", tab, projectId: null }), [go]);

  const data = query.data;
  // A link from an email or Slack alert (/command?mk=<content id>): open that Marketing item, then tidy the address.
  useEffect(() => {
    if (!data) return;
    const mk = new URLSearchParams(window.location.search).get("mk");
    if (!mk || !/^[0-9a-f-]{36}$/i.test(mk)) return;
    window.history.replaceState(null, "", window.location.pathname);
    go(
      data.isAdmin
        ? { mode: "admin", tab: "mk-schedule", mkFocus: mk }
        : { mode: "team", teamTab: "marketing", previewId: null, mkFocus: mk },
    );
  }, [!!data]); // eslint-disable-line react-hooks/exhaustive-deps
  // Leave requests waiting for approval, for the count beside "Leave" (this leave year).
  const leaveOn = (() => {
    const t = new Date();
    return `${t.getMonth() >= 6 ? t.getFullYear() : t.getFullYear() - 1}-07-01`;
  })();
  const leaveAdmin = useLeaveAdmin(leaveOn, !!data?.isAdmin);
  // Meetings with tasks ready to review, for the count beside Meetings.
  const meetings = useMeetings(!!data?.isAdmin);
  // Big events waiting for approval, for the count beside Events.
  const eventData = useEventData(!!data?.isAdmin);
  const mode = data?.isAdmin ? nav.mode : "team";
  const model = useMemo(() => (data ? createModel(data, mode) : null), [data, mode]);

  if (auth.loading || (signedIn && query.isLoading))
    return (
      <Shell sidebar={sidebar}>
        <LoadingPage />
      </Shell>
    );
  if (!signedIn) {
    return (
      <Shell sidebar={sidebar}>
        <div className="mx-auto mt-10 max-w-md rounded-lg border border-border bg-card p-8 text-center shadow-sm">
          <h2 className="bb-heading text-2xl">Your worklist</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Sign in with your work email to see your tasks, projects and what's due next.
          </p>
          <Button size="sm" asChild className="mt-6">
            <Link
              to="/auth"
              onClick={() => sessionStorage.setItem("leave-review-return", "/command")}
            >
              Team sign in
            </Link>
          </Button>
        </div>
      </Shell>
    );
  }
  if (query.isError)
    return (
      <Shell sidebar={sidebar}>
        <Empty>
          Couldn't load the Command Centre ({(query.error as Error).message}). Reload to try again.
        </Empty>
      </Shell>
    );
  if (!data || !model) {
    return (
      <Shell sidebar={sidebar}>
        <Empty>
          You're signed in as {auth.user?.email}, but that email isn't linked to anyone on the
          Command Centre team list yet. Ask an admin to add it, then reload.
        </Empty>
      </Shell>
    );
  }

  const actor = {
    byLabel: data.byLabel,
    isAdmin: data.isAdmin,
    onBehalfOf:
      data.isAdmin && mode === "team" && nav.previewId && nav.previewId !== data.myPersonId
        ? nav.previewId
        : null,
  };
  const counts: Partial<Record<AdminTab, number>> = {
    // Only what starts this week: the full list of held-back tasks runs into the thousands.
    future: model.startingWithin(7).length,
    approve:
      eventData.data?.ref && data.isAdmin
        ? eventsWaiting(
            eventData.data,
            roleInfo(
              eventData.data,
              model.people.map((p) => p.id),
            ),
          ).length
        : 0,
    leave: (leaveAdmin.data?.requests ?? []).filter((r) => r.status === "pending").length,
    meetings: (meetings.data?.meetings ?? []).filter((x) => x.status === "ready").length,
    "mk-schedule": mkCounts.data?.queue ?? 0,
    "mk-revisions": mkCounts.data?.revisions ?? 0,
  };

  // Five sections (Home, Projects, Events, Team, Setup); the current section's pages show as sub-tabs below.
  const current = sectionOf(nav.tab);
  const sectionCount = (sec: (typeof CC_SECTIONS)[number]) =>
    sec.id === "home"
      ? 0
      : sec.items.reduce((n, [id]) => n + (id === "future" ? 0 : (counts[id] ?? 0)), 0);
  const pill = (active: boolean) =>
    cn(
      "shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors",
      active
        ? "bg-white text-[var(--bb-navy)] shadow-sm"
        : "text-[#bcd7ee] hover:bg-white/10 hover:text-white",
    );
  const sectionTabs = (
    <div className="space-y-2">
      {/* Phones: one dropdown instead of a row that runs off the screen. */}
      <label className="block sm:hidden">
        <span className="sr-only">Section</span>
        <select
          value={current?.id ?? ""}
          onChange={(e) => {
            const sec = CC_SECTIONS.find((x) => x.id === e.target.value);
            if (sec) go({ tab: sec.items[0][0] });
          }}
          className="h-9 w-full rounded-full border-0 bg-white px-4 text-sm font-semibold text-[var(--bb-navy)]"
        >
          {CC_SECTIONS.map((sec) => {
            const n = sectionCount(sec);
            return (
              <option key={sec.id} value={sec.id}>
                {sec.label}
                {n ? ` (${n})` : ""}
              </option>
            );
          })}
        </select>
      </label>
      <nav
        className="hidden gap-1 overflow-x-auto whitespace-nowrap pb-1 [scrollbar-width:none] sm:flex"
        aria-label="Command Centre sections"
      >
        {CC_SECTIONS.map((sec) => {
          const n = sectionCount(sec);
          const active = current?.id === sec.id;
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => go({ tab: sec.items[0][0] })}
              aria-current={active ? "page" : undefined}
              className={pill(active)}
            >
              {sec.label}
              {n ? (
                <span className="ml-1.5 rounded-full bg-[var(--bb-aqua)] px-1.5 text-xs font-bold text-[var(--bb-navy)]">
                  {n}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>
      {current && current.items.length > 1 && (
        <nav
          className="flex items-end gap-x-1 overflow-x-auto whitespace-nowrap border-b border-white/15 [scrollbar-width:none]"
          aria-label={`${current.label} pages`}
        >
          {subTabGroups(current).map((group, gi, all) => (
            <div
              key={gi}
              className={cn(
                "flex items-end gap-x-1",
                // The last group (setup pages) sits on the right when a section has several.
                all.length > 1 && gi === all.length - 1 && "ml-auto pl-4",
              )}
            >
              {gi > 0 && !(all.length > 1 && gi === all.length - 1) && (
                <span aria-hidden className="mx-2 mb-2.5 h-4 w-px self-end bg-white/20" />
              )}
              {group.map(([id, label, Icon]) => {
                const on = nav.tab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => go({ tab: id })}
                    aria-current={on ? "page" : undefined}
                    className={cn(
                      "-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-2.5 pb-2 pt-1 text-[13px] font-semibold transition-colors",
                      on
                        ? "border-[var(--bb-aqua)] text-white"
                        : "border-transparent text-[#bcd7ee] hover:border-white/30 hover:text-white",
                    )}
                  >
                    <Icon className={cn("size-3.5", on ? "text-[var(--bb-aqua)]" : "opacity-70")} />
                    {label}
                    {counts[id] ? (
                      <span
                        className={cn(
                          "rounded-full px-1.5 text-[11px] font-bold",
                          on
                            ? "bg-[var(--bb-aqua)] text-[var(--bb-navy)]"
                            : "bg-white/15 text-white",
                        )}
                      >
                        {counts[id]}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
      )}
    </div>
  );

  return (
    <CcProvider value={{ m: model, actor, nav: { ...nav, mode }, go, refresh }}>
      <Shortcuts admin={mode === "admin"} onGo={goTab} />
      <Shell
        sidebar={sidebar}
        cc={{
          mode,
          tab: nav.tab,
          teamTab: nav.teamTab,
          isAdmin: data.isAdmin,
          counts,
          go: (patch: CcPatch) => go(patch),
        }}
        tabs={mode === "admin" && !sidebarOn ? sectionTabs : undefined}
        right={
          <>
            <NotificationBell
              enabled={!!mkLevel}
              onOpen={(n) =>
                go(
                  data.isAdmin
                    ? { mode: "admin", tab: "mk-schedule", mkFocus: n.content_id }
                    : {
                        mode: "team",
                        teamTab: "marketing",
                        previewId: null,
                        mkFocus: n.content_id,
                      },
                )
              }
            />
            {syncing && (
              <span
                role="status"
                className="flex items-center gap-1.5 rounded-full border border-white/20 bg-white/5 px-3 py-1 text-xs text-[#cfe3f3]"
                title="Creating and moving event tasks to match the calendar. You can keep working; please keep this page open until it's done."
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                Updating tasks from the calendar…
              </span>
            )}
            {mode === "admin" && <PageTipButton tab={nav.tab} />}
            <SearchButton />
            {data.isAdmin && !sidebarOn && (
              <div className="flex items-center gap-0.5 rounded-full border border-white/20 bg-white/5 p-1">
                {(
                  [
                    ["admin", "Admin"],
                    ["team", "My view"],
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={mode === m}
                    onClick={() => go({ mode: m })}
                    className={cn(
                      "h-7 rounded-full px-3 text-[13px] font-semibold transition-colors",
                      mode === m
                        ? "bg-white text-[var(--bb-navy)]"
                        : "text-[#cfe3f3] hover:text-white",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </>
        }
      >
        <Suspense fallback={<PageLoading />}>
          {mode === "admin" ? (
            <SelectionProvider key="admin">
              <PageTip tab={nav.tab} />
              {nav.tab === "overview" && <Overview />}
              {nav.tab === "people" && <PeopleView />}
              {nav.tab === "projects" && <ProjectsView />}
              {nav.tab === "events" && <EventsView part="upcoming" />}
              {nav.tab === "approve" && <EventsView part="approve" />}
              {nav.tab === "setup-workflows" && <EventsView part="setup" />}
              {nav.tab === "future" && <FutureWork />}
              {nav.tab === "workload" && <Workload />}
              {nav.tab === "team-list" && <TeamList />}
              {nav.tab === "recurring" && <RecurringView />}
              {nav.tab === "meetings" && <MeetingsView />}
              {nav.tab === "leave" && <LeaveView />}
              {nav.tab === "roles" && <RolesView />}
              {nav.tab.startsWith("mk-") && (
                <MarketingView
                  part={nav.tab.slice(3) as MkPart}
                  onPart={(p) => go({ tab: `mk-${p}` as AdminTab })}
                  focus={nav.mkFocus}
                  onFocusDone={() => go({ mkFocus: null })}
                />
              )}
              <BulkBar />
              {/* room so the selection bar never covers the last rows */}
              <div className="h-20" aria-hidden />
            </SelectionProvider>
          ) : (
            <TeamView />
          )}
        </Suspense>
      </Shell>
    </CcProvider>
  );
}

function Shell({
  children,
  right,
  tabs,
  note,
  sidebar,
  cc,
}: {
  sidebar: { on: boolean; set: (on: boolean) => void };
  cc?: React.ComponentProps<typeof SidebarLayout>["cc"];
  children: React.ReactNode;
  right?: React.ReactNode;
  tabs?: React.ReactNode;
  /** Small print under the tabs, e.g. who's signed in. */
  note?: string;
}) {
  const [slot, setSlot] = useHeroSlot();
  const user = useAuth().session?.user ?? null;
  // Past the header band, a slim copy of the tabs stays at the top so navigation is always in reach.
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    if (!tabs) return;
    const on = () => setStuck(window.scrollY > 220);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, [!!tabs]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <SidebarLayout on={sidebar.on} onHide={() => sidebar.set(false)} cc={cc}>
      <div className="cc-brand min-h-screen bg-[#F3F6FA] [--radius:0.5rem]">
        {tabs && (
          <div
            aria-hidden={!stuck}
            inert={!stuck}
            data-sticky-nav
            // Same look as the header band (cc-hero) without its sparkles and glow.
            style={{ backgroundImage: "none" }}
            className={cn(
              "cc-hero fixed inset-x-0 top-0 z-40 bg-[#00254c]/95 shadow-lg backdrop-blur transition-transform duration-200",
              stuck ? "translate-y-0" : "-translate-y-full",
            )}
          >
            <div className="mx-auto w-full max-w-[1400px] px-4 pt-2 sm:px-6">{tabs}</div>
          </div>
        )}
        {/* Navy→blue band (style guide gradient) with the header, tabs and the page's title area */}
        <div className="cc-hero relative overflow-hidden text-white">
          <div className="relative mx-auto w-full max-w-[1400px] px-4 pb-20 sm:px-6">
            <header className="flex flex-wrap items-center justify-between gap-3 py-4">
              <div className="flex items-center gap-3">
                {!sidebar.on && (
                  <img
                    src="/bb-logo.png"
                    alt="Business Blueprint"
                    className="h-6 w-auto brightness-0 invert"
                  />
                )}
                <span className="bb-heading text-xl text-[#cfe3f3]">
                  {sidebar.on ? "Command Centre" : "· Command Centre"}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {right}
                {!sidebar.on && (
                  <Link
                    to="/"
                    aria-label="Calendar"
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/20 px-3 text-[13px] font-semibold text-[#cfe3f3] hover:bg-white/10 hover:text-white"
                  >
                    <CalendarDays className="size-3.5" aria-hidden />
                    <span className="hidden sm:inline">Calendar</span>
                  </Link>
                )}
                {!sidebar.on && user && (
                  <AccountMenu user={user} tone="dark" onShowSidebar={() => sidebar.set(true)} />
                )}
              </div>
            </header>
            {tabs}
            {note && <p className="mt-2 text-xs text-[#8fb6d8]">{note}</p>}
            <div ref={setSlot} />
          </div>
        </div>
        <main className="relative mx-auto -mt-14 w-full max-w-[1400px] px-4 pb-10 sm:px-6">
          <HeroSlotProvider el={slot}>{children}</HeroSlotProvider>
        </main>
      </div>
    </SidebarLayout>
  );
}
