// The calendar page's top bar: where you are and where you can go (Calendar | Command Centre | Marketing), and one
// account menu (change password, sign out). Not shown when the sidebar is on: the sidebar has the same links.
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import {
  CalendarDays,
  ChevronDown,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Moon,
  PanelLeft,
  Sun,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTheme, type ThemeChoice } from "@/lib/theme";
import { ChangePasswordDialog } from "@/components/ChangePasswordDialog";
import { useOpenMarketing } from "@/components/marketing/MarketingButton";
import { cn } from "@/lib/utils";

const db = supabase as unknown as SupabaseClient;

/** "Wayne Maxilom" → "WM"; falls back to the email's first letters. */
export function initialsOf(name: string | null | undefined, email: string | null | undefined) {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length)
    return (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
  const local = (email ?? "").split("@")[0].replace(/[^a-z]/gi, "");
  return (local.slice(0, 2) || "?").toUpperCase();
}

function useMyName(email: string | undefined) {
  return useQuery({
    queryKey: ["my-name", email],
    enabled: !!email,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const r = await db.from("cc_people").select("name").ilike("email", email!).maybeSingle();
      return ((r.data as { name?: string } | null)?.name ?? null) as string | null;
    },
  });
}

export function CalendarTopBar({
  user,
  onShowSidebar,
}: {
  user: User | null;
  onShowSidebar?: () => void;
}) {
  const marketing = useOpenMarketing(!!user);

  if (!user)
    return (
      <div className="mb-4 flex justify-end">
        <Button asChild variant="outline" size="sm" className="rounded-full">
          <Link to="/auth">Team sign in</Link>
        </Button>
      </div>
    );

  const pages = [
    { id: "calendar", label: "Calendar", icon: CalendarDays },
    { id: "command", label: "Command Centre", icon: LayoutDashboard },
    ...(marketing.has ? [{ id: "marketing", label: "Marketing", icon: Megaphone }] : []),
  ] as const;
  const pageButton = (id: string, children: React.ReactNode, className: string) =>
    id === "calendar" ? (
      <span key={id} aria-current="page" className={className}>
        {children}
      </span>
    ) : id === "command" ? (
      <Link key={id} to="/command" className={className}>
        {children}
      </Link>
    ) : (
      <button key={id} type="button" onClick={marketing.open} className={className}>
        {children}
      </button>
    );

  return (
    <nav aria-label="Pages" className="mb-4 flex items-center justify-between gap-3">
      {/* Wide screens: the switcher, with the current page highlighted. */}
      <div className="hidden items-center gap-1 rounded-full border border-border bg-surface p-1 sm:flex">
        {pages.map((p) =>
          pageButton(
            p.id,
            <>
              <p.icon className="size-4" /> {p.label}
            </>,
            cn(
              "inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition",
              p.id === "calendar"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-foreground",
            ),
          ),
        )}
      </div>
      {/* Phones: one dropdown. */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className="rounded-full sm:hidden">
            <CalendarDays className="size-4" /> Calendar <ChevronDown className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-52">
          {pages.map((p) => (
            <DropdownMenuItem
              key={p.id}
              asChild={p.id === "command"}
              onSelect={p.id === "marketing" ? marketing.open : undefined}
            >
              {p.id === "command" ? (
                <Link to="/command">
                  <p.icon className="size-4" /> {p.label}
                </Link>
              ) : (
                <span className={cn(p.id === "calendar" && "font-semibold")}>
                  <p.icon className="mr-2 inline size-4" />
                  {p.label}
                  {p.id === "calendar" ? " (here)" : ""}
                </span>
              )}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <AccountMenu user={user} onShowSidebar={onShowSidebar} />
    </nav>
  );
}

/** Your initials; opens your name and email, Change password, Show sidebar and Sign out. Used on every page. */
export function AccountMenu({
  user,
  onShowSidebar,
  tone = "light",
}: {
  user: User;
  /** Offered when the sidebar is off. */
  onShowSidebar?: () => void;
  /** "dark" on the Command Centre's navy header. */
  tone?: "light" | "dark";
}) {
  const name = useMyName(user.email).data ?? null;
  const [pwOpen, setPwOpen] = useState(false);
  const [theme, setTheme] = useTheme();
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Your account"
            className={cn(
              "ml-auto inline-flex items-center gap-1 rounded-full p-0.5 pr-2 transition",
              tone === "dark"
                ? "ring-1 ring-white/25 hover:bg-white/10"
                : "ring-1 ring-border hover:bg-accent",
            )}
          >
            <span
              className={cn(
                "grid size-8 place-items-center rounded-full text-xs font-bold",
                tone === "dark"
                  ? "bg-white text-[var(--bb-navy)]"
                  : "bg-primary text-primary-foreground",
              )}
            >
              {initialsOf(name, user.email)}
            </span>
            <ChevronDown
              className={cn(
                "size-3.5",
                tone === "dark" ? "text-[#cfe3f3]" : "text-muted-foreground",
              )}
            />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuLabel className="font-normal">
            {name && <div className="truncate text-sm font-semibold">{name}</div>}
            <div className="truncate text-xs text-muted-foreground">{user.email}</div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {onShowSidebar && (
            <DropdownMenuItem onSelect={onShowSidebar}>
              <PanelLeft className="size-4" /> Show sidebar
            </DropdownMenuItem>
          )}
          {user.email && (
            <DropdownMenuItem onSelect={() => setPwOpen(true)}>
              <KeyRound className="size-4" /> Change password
            </DropdownMenuItem>
          )}
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              {theme === "dark" ? <Moon className="size-4" /> : <Sun className="size-4" />}
              Appearance
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup
                value={theme}
                onValueChange={(v) => setTheme(v as ThemeChoice)}
              >
                <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="system">Match my device</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={async () => {
              await supabase.auth.signOut();
              toast("Signed out");
            }}
          >
            <LogOut className="size-4" /> Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {user.email && (
        <ChangePasswordDialog
          email={user.email}
          trigger={null}
          open={pwOpen}
          onOpenChange={setPwOpen}
        />
      )}
    </>
  );
}
