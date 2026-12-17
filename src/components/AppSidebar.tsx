import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  BadgeCheck,
  Sprout,
  CalendarClock,
  Moon,
  RotateCcw,
  Sun,
  Upload,
  CalendarOff,
  CalendarRange,
  FolderKanban,
  KeyRound,
  LayoutDashboard,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  MessagesSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Repeat,
  Scale,
  UserRound,
  Users,
  UsersRound,
  Workflow,
  ListChecks,
  type LucideIcon,
  CalendarCheck2,
  CalendarDays,
  Flag,
  Megaphone,
} from "lucide-react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { ChangePasswordDialog } from "@/components/ChangePasswordDialog";
import { Avatar } from "@/components/cc/bits";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
import { useMarketingLevel } from "@/lib/marketing/level";
import { useTheme } from "@/lib/theme";
import { CALENDAR_VIEWS, type CalendarView } from "@/lib/calendar-views";

/* One sidebar shared by the calendar and the Command Centre. Each viewer chooses whether to use it;
   the choice and the last calendar view are per-browser conveniences kept in localStorage. */

const SIDEBAR_KEY = "bb.sidebar";
export const CAL_VIEW_KEY = "bb.calendarView";
const CC_NAV_KEY = "cc.nav";

const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* private window: the choice just isn't remembered */
  }
};

/** Whether this viewer has the sidebar switched on (off by default). */
export function useSidebarPref(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(false);
  useEffect(() => setOn(read(SIDEBAR_KEY) === "on"), []);
  return [
    on,
    (next) => {
      write(SIDEBAR_KEY, next ? "on" : "off");
      setOn(next);
    },
  ];
}

export type CcTab =
  | "overview"
  | "people"
  | "projects"
  | "future"
  | "workload"
  | "events"
  | "approve"
  | "setup-workflows"
  | "team-list"
  | "roles"
  | "recurring"
  | "meetings"
  | "leave"
  | "mk-schedule"
  | "mk-submissions"
  | "mk-revisions"
  | "mk-calendar"
  | "mk-approvals"
  | "mk-campaigns"
  | "mk-access";
/** The admin pages in five sections: where you work (Home, Projects, Events, Team) and where you configure
 *  (Setup). Each section's pages show as its sub-tabs; the sidebar lists them under the section. */
export const CC_SECTIONS: {
  id: "home" | "projects" | "events" | "team" | "marketing" | "setup";
  label: string;
  items: [CcTab, string, LucideIcon][];
}[] = [
  {
    id: "home",
    label: "Home",
    items: [
      ["overview", "Today", LayoutDashboard],
      ["future", "Coming up", CalendarClock],
    ],
  },
  { id: "projects", label: "Projects", items: [["projects", "Projects", FolderKanban]] },
  {
    id: "events",
    label: "Events",
    items: [
      ["events", "Upcoming", CalendarDays],
      ["approve", "To approve", CalendarCheck2],
    ],
  },
  {
    id: "team",
    label: "Team",
    items: [
      ["workload", "Workload", Scale],
      ["people", "Worklists", Users],
      ["leave", "Who's away", CalendarOff],
      ["meetings", "Meetings", MessagesSquare],
    ],
  },
  {
    id: "marketing",
    label: "Marketing",
    items: [
      ["mk-schedule", "Schedule", CalendarClock],
      ["mk-submissions", "Upload", Upload],
      ["mk-revisions", "Revisions", RotateCcw],
      ["mk-calendar", "Calendar", Megaphone],
      ["mk-approvals", "Approvals", BadgeCheck],
      ["mk-campaigns", "Campaigns", Flag],
      ["mk-access", "Access", KeyRound],
    ],
  },
  {
    id: "setup",
    label: "Setup",
    items: [
      ["setup-workflows", "Workflows & event types", Workflow],
      ["recurring", "Repeating tasks", Repeat],
      ["roles", "Roles", BadgeCheck],
      ["team-list", "Team list", ListChecks],
    ],
  },
];
/** The section a page belongs to (hidden pages, like Meetings, belong to none). */
export const sectionOf = (tab: CcTab) => CC_SECTIONS.find((s) => s.items.some(([t]) => t === tab));
/** The sidebar's groups: one per section. */
export const CC_ADMIN_GROUPS = CC_SECTIONS.map((s) => ({ label: s.label, items: s.items }));

export interface CcPatch {
  mode?: "admin" | "team";
  tab?: CcTab;
  teamTab?: "mine" | "team" | "meetings" | "marketing";
  previewId?: string | null;
  projectId?: string | null;
}

interface CalendarSide {
  view: CalendarView;
  onView: (v: CalendarView) => void;
  /** Pending leave requests, shown on the Team calendar item. */
  pending?: number;
}
interface CcSide {
  mode: "admin" | "team";
  tab: CcTab;
  teamTab: "mine" | "team" | "meetings" | "marketing";
  isAdmin: boolean;
  /** Small counts beside page names, e.g. scheduled tasks or meetings to review. */
  counts?: Partial<Record<CcTab, number>>;
  go: (patch: CcPatch) => void;
}

/** Shows a button to turn the sidebar on. `tone` matches the background it sits on. */
export function SidebarToggle({
  onClick,
  tone = "light",
}: {
  onClick: () => void;
  tone?: "light" | "dark";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title="Show the sidebar"
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold transition-colors",
        tone === "dark"
          ? "border-white/20 text-[#cfe3f3] hover:bg-white/10 hover:text-white"
          : "border-border bg-surface text-foreground hover:bg-accent",
      )}
    >
      <PanelLeftOpen className="size-4" /> Sidebar
    </button>
  );
}

/** Wraps a page. With the sidebar off it renders the page as it was; with it on, the sidebar sits
 *  on the left (a slide-out menu on phones and tablets). */
export function SidebarLayout({
  on,
  onHide,
  calendar,
  cc,
  children,
}: {
  on: boolean;
  onHide: () => void;
  calendar?: CalendarSide;
  cc?: CcSide;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  if (!on) return <>{children}</>;
  const nav = (inSheet: boolean) => (
    <SidebarNav
      calendar={calendar}
      cc={cc}
      onHide={onHide}
      onPick={() => setOpen(false)}
      inSheet={inSheet}
    />
  );
  return (
    <div className="lg:pl-[248px]">
      <aside
        aria-label="Sidebar"
        className="bb-sidebar fixed inset-y-0 left-0 z-40 hidden w-[248px] flex-col lg:flex"
      >
        {nav(false)}
      </aside>
      {/* Phones and tablets: a slim bar with a menu button */}
      <div className="bb-sidebar-bar sticky top-0 z-40 flex items-center gap-2 px-3 py-2 lg:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="grid size-9 place-items-center rounded-lg text-[#00254c] hover:bg-[#EEF3F8]"
          aria-label="Open menu"
        >
          <Menu className="size-5" />
        </button>
        <img src="/bb-logo.png" alt="Business Blueprint" className="h-5 w-auto" />
      </div>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="left"
          className="bb-sidebar w-[272px] max-w-[85vw] border-0 p-0 [&>button]:hidden"
        >
          <SheetTitle className="sr-only">Menu</SheetTitle>
          {nav(true)}
        </SheetContent>
      </Sheet>
      {children}
    </div>
  );
}

const VIEW_ICON: Record<CalendarView, LucideIcon> = {
  master: CalendarRange,
  members: Users,
  aus: MapPin,
  nz: MapPin,
  emerging: Sprout,
  team: UsersRound,
};

function SidebarNav({
  calendar,
  cc,
  onHide,
  onPick,
  inSheet,
}: {
  calendar?: CalendarSide;
  cc?: CcSide;
  onHide: () => void;
  onPick: () => void;
  inSheet: boolean;
}) {
  const navigate = useNavigate();
  const { user } = useAuth();
  // On the calendar page we don't have the Command Centre's data, so ask whether this person is a CC admin.
  const [ccAdmin, setCcAdmin] = useState<boolean | null>(cc ? cc.isAdmin : null);
  useEffect(() => {
    if (cc) return setCcAdmin(cc.isAdmin);
    if (!user) return setCcAdmin(null);
    let live = true;
    // The Command Centre functions aren't in the generated types (same approach as src/lib/cc/data.ts).
    void (supabase as unknown as SupabaseClient)
      .rpc("cc_is_admin")
      .then(({ data }) => live && setCcAdmin(Boolean(data)));
    return () => {
      live = false;
    };
  }, [cc, user]);

  const pickView = (v: CalendarView) => {
    onPick();
    if (calendar) return calendar.onView(v);
    write(CAL_VIEW_KEY, v);
    void navigate({ to: "/" });
  };
  const pickCc = (patch: CcPatch) => {
    onPick();
    if (cc) return cc.go(patch);
    let saved: Record<string, unknown> = {};
    try {
      saved = JSON.parse(read(CC_NAV_KEY) ?? "{}") as Record<string, unknown>;
    } catch {
      /* start fresh */
    }
    write(CC_NAV_KEY, JSON.stringify({ ...saved, projectId: null, ...patch }));
    void navigate({ to: "/command" });
  };

  const ccActive = (patch: CcPatch) =>
    !!cc &&
    (patch.mode ?? "admin") === cc.mode &&
    (patch.tab === undefined || patch.tab === cc.tab) &&
    (patch.teamTab === undefined || patch.teamTab === cc.teamTab);

  const mkLevel = useMarketingLevel(!!user).data;
  const teamItems: [string, LucideIcon, CcPatch][] = [
    ["My work", UserRound, { mode: "team", teamTab: "mine" }],
    ["My projects", FolderKanban, { mode: "team", teamTab: "team" }],
    ["My meetings", MessagesSquare, { mode: "team", teamTab: "meetings" }],
    // Marketing members (not admins, who have the Marketing section): their Marketing workspace.
    ...(mkLevel && !cc?.isAdmin
      ? [
          ["Marketing", Megaphone, { mode: "team", teamTab: "marketing" }] as [
            string,
            LucideIcon,
            CcPatch,
          ],
        ]
      : []),
  ];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-16 shrink-0 items-center justify-between gap-2 pl-5 pr-3">
        <Link to="/" onClick={onPick} aria-label="Business Blueprint calendar">
          <img src="/bb-logo.png" alt="Business Blueprint" className="h-[22px] w-auto" />
        </Link>
        <button
          type="button"
          onClick={inSheet ? onPick : onHide}
          title={inSheet ? "Close menu" : "Hide sidebar"}
          aria-label={inSheet ? "Close menu" : "Hide sidebar"}
          className="grid size-8 place-items-center rounded-lg text-[#7A8CA3] transition-colors hover:bg-[#EEF3F8] hover:text-[#00254c]"
        >
          <PanelLeftClose className="size-[18px]" />
        </button>
      </div>
      <nav className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 pt-1" aria-label="Main">
        <Group label="Calendar">
          {CALENDAR_VIEWS.map((v) => (
            <Item
              key={v.id}
              icon={VIEW_ICON[v.id]}
              active={!!calendar && calendar.view === v.id}
              onClick={() => pickView(v.id)}
              count={v.id === "team" ? calendar?.pending : undefined}
              alert
            >
              {v.label}
            </Item>
          ))}
        </Group>
        {user && ccAdmin === false && (
          <Group label="Command Centre">
            {teamItems.map(([label, icon, patch]) => (
              <Item key={label} icon={icon} active={ccActive(patch)} onClick={() => pickCc(patch)}>
                {label}
              </Item>
            ))}
          </Group>
        )}
        {user &&
          ccAdmin &&
          CC_ADMIN_GROUPS.map((g) => (
            <Group key={g.label} label={g.label}>
              {g.items.map(([tab, label, icon]) => {
                const patch: CcPatch = { mode: "admin", tab };
                return (
                  <Item
                    key={tab}
                    icon={icon}
                    active={ccActive(patch)}
                    onClick={() => pickCc(patch)}
                    count={cc?.counts?.[tab]}
                  >
                    {label}
                  </Item>
                );
              })}
              {g.label === "Team" && (
                <Item
                  icon={UserRound}
                  active={ccActive({ mode: "team", teamTab: "mine" })}
                  onClick={() => pickCc({ mode: "team", teamTab: "mine", previewId: null })}
                >
                  Team view
                </Item>
              )}
            </Group>
          ))}
      </nav>
      <div className="shrink-0 border-t border-[#E7ECF2] p-3">
        {user?.email ? (
          <div className="flex items-center gap-2.5 rounded-xl px-2 py-1.5">
            <Avatar name={user.email.split("@")[0].replace(/[._-]+/g, " ")} size={30} />
            <span
              className="min-w-0 flex-1 truncate text-[13px] font-medium text-[#33475F]"
              title={user.email}
            >
              {user.email}
            </span>
            <ThemeToggle />
            <ChangePasswordDialog
              email={user.email}
              trigger={
                <IconButton label="Change password">
                  <KeyRound className="size-4" />
                </IconButton>
              }
            />
            <IconButton
              label="Sign out"
              onClick={async () => {
                await supabase.auth.signOut();
                toast("Signed out");
              }}
            >
              <LogOut className="size-4" />
            </IconButton>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void navigate({ to: "/auth" })}
            className="flex h-9 w-full items-center justify-center gap-2 rounded-full bg-[linear-gradient(90deg,#0077c1,#00bddd)] text-sm font-semibold text-white shadow-sm hover:opacity-95"
          >
            <LogIn className="size-4" /> Team sign in
          </button>
        )}
      </div>
    </div>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mt-5 first:mt-1">
      <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#8A9BB0]">
        {label}
      </p>
      <ul className="space-y-px">{children}</ul>
    </div>
  );
}

function Item({
  icon: Icon,
  active,
  onClick,
  count,
  alert,
  children,
}: {
  icon: LucideIcon;
  active: boolean;
  onClick: () => void;
  count?: number;
  /** Show the count as a red alert badge. */
  alert?: boolean;
  children: ReactNode;
}) {
  return (
    <li className="relative">
      {active && (
        <span
          aria-hidden
          className="absolute -left-3 top-1.5 h-6 w-[3px] rounded-r-full bg-[#0077c1]"
        />
      )}
      <button
        type="button"
        onClick={onClick}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-left text-[14px] transition-colors",
          active
            ? "bg-[#E8F3FB] font-semibold text-[#00254c]"
            : "font-medium text-[#3D5068] hover:bg-[#F1F5F9] hover:text-[#00254c]",
        )}
      >
        <Icon
          className={cn("size-[17px] shrink-0", active ? "text-[#0077c1]" : "text-[#8A9BB0]")}
          strokeWidth={active ? 2.25 : 2}
        />
        <span className="min-w-0 flex-1 truncate">{children}</span>
        {count ? (
          <span
            className={cn(
              "min-w-5 rounded-full px-1.5 text-center text-[11px] font-semibold leading-5",
              alert ? "bg-[#f15b43] text-white" : "bg-[#EEF2F7] text-[#4B5D73]",
            )}
          >
            {count}
          </span>
        ) : null}
      </button>
    </li>
  );
}

const IconButton = ({
  label,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string; children: ReactNode }) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    {...props}
    className="grid size-8 shrink-0 place-items-center rounded-lg text-[#7A8CA3] transition-colors hover:bg-[#EEF3F8] hover:text-[#00254c]"
  >
    {children}
  </button>
);

/** Light / dark switch for the sidebar (the full choice, incl. "Match my device", is in the account menu). */
function ThemeToggle() {
  const [theme, setTheme] = useTheme();
  const dark =
    theme === "dark" ||
    (theme === "system" &&
      typeof document !== "undefined" &&
      document.documentElement.classList.contains("dark"));
  return (
    <IconButton
      label={dark ? "Light mode" : "Dark mode"}
      onClick={() => setTheme(dark ? "light" : "dark")}
    >
      {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </IconButton>
  );
}
