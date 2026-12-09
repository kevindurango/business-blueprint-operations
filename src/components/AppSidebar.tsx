import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  CalendarDays,
  KeyRound,
  LogIn,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { ChangePasswordDialog } from "@/components/ChangePasswordDialog";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";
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
  "overview" | "people" | "projects" | "future" | "workload" | "events" | "team-list" | "roles";
export interface CcPatch {
  mode?: "admin" | "team";
  tab?: CcTab;
  teamTab?: "mine" | "team";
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
  teamTab: "mine" | "team";
  isAdmin: boolean;
  futureCount?: number;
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
  const nav = (
    <SidebarNav calendar={calendar} cc={cc} onHide={onHide} onPick={() => setOpen(false)} />
  );
  return (
    <div className="lg:pl-64">
      <aside
        aria-label="Sidebar"
        className="bb-sidebar fixed inset-y-0 left-0 z-40 hidden w-64 flex-col lg:flex"
      >
        {nav}
      </aside>
      {/* Phones and tablets: a slim bar with a menu button */}
      <div className="bb-sidebar sticky top-0 z-40 flex items-center gap-3 px-4 py-2.5 lg:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="grid size-9 place-items-center rounded-full text-white hover:bg-white/10"
          aria-label="Open menu"
        >
          <Menu className="size-5" />
        </button>
        <img
          src="/bb-logo.png"
          alt="Business Blueprint"
          className="h-5 w-auto brightness-0 invert"
        />
      </div>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="bb-sidebar w-72 border-0 p-0 text-white">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          {nav}
        </SheetContent>
      </Sheet>
      {children}
    </div>
  );
}

function SidebarNav({
  calendar,
  cc,
  onHide,
  onPick,
}: {
  calendar?: CalendarSide;
  cc?: CcSide;
  onHide: () => void;
  onPick: () => void;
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

  const onCc = !!cc;
  const ccActive = (patch: CcPatch) =>
    onCc &&
    (patch.mode ?? "admin") === cc.mode &&
    (patch.tab === undefined || patch.tab === cc.tab) &&
    (patch.teamTab === undefined || patch.teamTab === cc.teamTab);

  const adminItems: [string, CcPatch, number?][] = [
    ["Team overview", { mode: "admin", tab: "overview" }],
    ["People", { mode: "admin", tab: "people" }],
    ["Projects", { mode: "admin", tab: "projects" }],
    ["Future work", { mode: "admin", tab: "future" }, cc?.futureCount],
    ["Workload & delegate", { mode: "admin", tab: "workload" }],
    ["Team view", { mode: "team", teamTab: "mine", previewId: null }],
  ];
  const setupItems: [string, CcPatch][] = [
    ["Events & workflows", { mode: "admin", tab: "events" }],
    ["Team list", { mode: "admin", tab: "team-list" }],
    ["Roles", { mode: "admin", tab: "roles" }],
  ];
  const teamItems: [string, CcPatch][] = [
    ["My work", { mode: "team", teamTab: "mine" }],
    ["My projects", { mode: "team", teamTab: "team" }],
  ];

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-2 px-5 pb-4 pt-5">
        <Link to="/" onClick={onPick} aria-label="Business Blueprint calendar">
          <img
            src="/bb-logo.png"
            alt="Business Blueprint"
            className="h-6 w-auto brightness-0 invert"
          />
        </Link>
      </div>
      <nav className="min-h-0 flex-1 overflow-y-auto px-3 pb-4" aria-label="Main">
        <Group label="Calendar" icon={<CalendarDays className="size-3.5" />}>
          {CALENDAR_VIEWS.map((v) => (
            <Item
              key={v.id}
              active={!!calendar && calendar.view === v.id}
              onClick={() => pickView(v.id)}
              count={v.id === "team" ? calendar?.pending : undefined}
              alert
            >
              {v.label}
            </Item>
          ))}
        </Group>
        {user && ccAdmin !== null && (
          <Group label="Command Centre">
            {ccAdmin
              ? adminItems.map(([label, patch, count]) => (
                  <Item
                    key={label}
                    active={ccActive(patch)}
                    onClick={() => pickCc(patch)}
                    count={count}
                  >
                    {label}
                  </Item>
                ))
              : teamItems.map(([label, patch]) => (
                  <Item key={label} active={ccActive(patch)} onClick={() => pickCc(patch)}>
                    {label}
                  </Item>
                ))}
          </Group>
        )}
        {user && ccAdmin && (
          <Group label="Setup">
            {setupItems.map(([label, patch]) => (
              <Item key={label} active={ccActive(patch)} onClick={() => pickCc(patch)} small>
                {label}
              </Item>
            ))}
          </Group>
        )}
      </nav>
      <div className="border-t border-white/10 px-3 py-3">
        {user?.email && (
          <p className="truncate px-3 pb-2 text-xs text-[#8fb6d8]" title={user.email}>
            {user.email}
          </p>
        )}
        {user?.email && (
          <ChangePasswordDialog
            email={user.email}
            trigger={
              <FooterButton>
                <KeyRound className="size-4" /> Change password
              </FooterButton>
            }
          />
        )}
        {user ? (
          <FooterButton
            onClick={async () => {
              await supabase.auth.signOut();
              toast("Signed out");
            }}
          >
            <LogOut className="size-4" /> Sign out
          </FooterButton>
        ) : (
          <FooterButton onClick={() => void navigate({ to: "/auth" })}>
            <LogIn className="size-4" /> Team sign in
          </FooterButton>
        )}
        <FooterButton onClick={onHide}>
          <PanelLeftClose className="size-4" /> Hide sidebar
        </FooterButton>
      </div>
    </div>
  );
}

function Group({
  label,
  icon,
  children,
}: {
  label: string;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mt-4 first:mt-0">
      <p className="flex items-center gap-1.5 px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8fb6d8]">
        {icon}
        {label}
      </p>
      <ul className="space-y-0.5">{children}</ul>
    </div>
  );
}

function Item({
  active,
  onClick,
  count,
  alert,
  small,
  children,
}: {
  active: boolean;
  onClick: () => void;
  count?: number;
  /** Show the count as a red alert badge. */
  alert?: boolean;
  small?: boolean;
  children: ReactNode;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left font-medium transition-colors",
          small ? "text-[13px]" : "text-sm",
          active
            ? "bg-white text-[var(--bb-navy,#00254c)] shadow-sm"
            : "text-[#cfe3f3] hover:bg-white/10 hover:text-white",
        )}
      >
        <span className="truncate">{children}</span>
        {count ? (
          <span
            className={cn(
              "rounded-full px-1.5 text-xs font-semibold",
              alert ? "bg-[#f15b43] text-white" : active ? "bg-[#00254c]/10" : "bg-white/15",
            )}
          >
            {count}
          </span>
        ) : null}
      </button>
    </li>
  );
}

const FooterButton = ({
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode }) => (
  <button
    type="button"
    {...props}
    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium text-[#cfe3f3] transition-colors hover:bg-white/10 hover:text-white"
  >
    {children}
  </button>
);
