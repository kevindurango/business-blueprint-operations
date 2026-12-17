// Search (Ctrl+K / ⌘K): go to any page, or find a task, project or person and jump to it.
import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { CalendarDays } from "lucide-react";
import { CC_SECTIONS } from "@/components/AppSidebar";
import { useMarketingLevel } from "@/lib/marketing/level";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { isOpen } from "@/lib/cc/compute";
import type { Task } from "@/lib/cc/types";
import { useCc } from "./context";

/** A result matches when it contains every word typed (in any order), not scattered letters. */
const matchWords = (value: string, search: string) => {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const v = value.toLowerCase();
  return words.every((w) => v.includes(w)) ? 1 : 0;
};

/** After navigating, bring a task row into view, open it and flash it. */
function revealTask(id: string, tries = 12) {
  const el = document.getElementById(`task-${id}`);
  if (!el) {
    if (tries > 0) window.setTimeout(() => revealTask(id, tries - 1), 150);
    return;
  }
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  const toggle = el.querySelector<HTMLButtonElement>("button[aria-expanded='false']");
  toggle?.click();
  el.classList.add("cc-flash");
  window.setTimeout(() => el.classList.remove("cc-flash"), 1800);
}

/** The team view's tabs, for "Go to" in My view. */
const TEAM_PAGES: [string, "mine" | "team" | "meetings" | "marketing"][] = [
  ["My work", "mine"],
  ["Projects", "team"],
  ["Meetings", "meetings"],
  ["Marketing", "marketing"],
];

export function SearchButton() {
  const { m, nav, go } = useCc();
  const navigate = useNavigate();
  const hasMarketing = !!useMarketingLevel().data;
  const [open, setOpen] = useState(false);
  const admin = nav.mode === "admin";
  const me = m.data.myPersonId;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    // The "/" shortcut (Shortcuts.tsx) opens it too.
    const onOpenEvent = () => setOpen(true);
    window.addEventListener("cc-open-search", onOpenEvent);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("cc-open-search", onOpenEvent);
    };
  }, []);

  // Admins search everything they can see; in Team view, your own tasks and projects.
  const tasks = (admin ? [...m.allTasks] : m.tasks.filter((t) => t.person_id === me)).sort(
    (a, b) =>
      Number(isOpen(b)) - Number(isOpen(a)) || (a.due ?? "9999").localeCompare(b.due ?? "9999"),
  );
  const projects = admin
    ? m.projects
    : m.projects.filter(
        (pr) =>
          pr.lead_id === me ||
          m.projTasks(pr.id).some((t) => t.person_id === me) ||
          m.projMs(pr.id).some((x) => x.owner_id === me),
      );
  const people = admin ? m.people : [];

  const openTask = (t: Task) => {
    setOpen(false);
    if (admin) {
      if (t.project_id) go({ tab: "projects", projectId: t.project_id });
      else go({ tab: "people", personId: t.person_id });
    } else go({ teamTab: "mine" });
    revealTask(t.id);
  };

  return (
    <>
      <button
        type="button"
        className="inline-flex h-8 items-center gap-2 rounded-full border border-white/20 bg-white/5 px-3 text-[13px] font-semibold text-[#cfe3f3] transition-colors hover:bg-white/10 hover:text-white"
        onClick={() => setOpen(true)}
        aria-label="Search pages, tasks, projects and people"
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden
        >
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
        <span>Search</span>
        <kbd className="hidden rounded border border-white/25 px-1 text-[10px] font-normal sm:inline">
          Ctrl K
        </kbd>
      </button>
      <CommandDialog open={open} onOpenChange={setOpen} filter={matchWords}>
        <CommandInput
          placeholder={
            admin
              ? "Go to a page, or search tasks, projects and people…"
              : "Go to a page, or search your tasks and projects…"
          }
        />
        <CommandList className="max-h-[60vh]">
          <CommandEmpty>Nothing matches.</CommandEmpty>
          <CommandGroup heading="Go to">
            {admin
              ? CC_SECTIONS.flatMap((sec) =>
                  sec.items.map(([id, label, Icon]) => (
                    <CommandItem
                      key={id}
                      value={`go ${sec.label} ${label}`}
                      onSelect={() => {
                        setOpen(false);
                        go({ mode: "admin", tab: id, projectId: null });
                      }}
                    >
                      <Icon className="size-4 text-muted-foreground" />
                      <span className="text-muted-foreground">{sec.label} ›</span> {label}
                    </CommandItem>
                  )),
                )
              : TEAM_PAGES.filter(([, t]) => t !== "marketing" || hasMarketing).map(
                  ([label, teamTab]) => (
                    <CommandItem
                      key={teamTab}
                      value={`go ${label}`}
                      onSelect={() => {
                        setOpen(false);
                        go({ teamTab });
                      }}
                    >
                      {label}
                    </CommandItem>
                  ),
                )}
            <CommandItem
              value="go calendar master"
              onSelect={() => {
                setOpen(false);
                void navigate({ to: "/" });
              }}
            >
              <CalendarDays className="size-4 text-muted-foreground" /> Calendar
            </CommandItem>
          </CommandGroup>
          {people.length > 0 && (
            <CommandGroup heading="People">
              {people.map((p) => (
                <CommandItem
                  key={p.id}
                  value={`person ${p.name} ${p.role_title}`}
                  onSelect={() => {
                    setOpen(false);
                    go({ tab: "people", personId: p.id });
                  }}
                >
                  <span className="font-medium">{p.name}</span>
                  <span className="ml-2 truncate text-xs text-muted-foreground">
                    {p.role_title}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {projects.length > 0 && (
            <CommandGroup heading="Projects">
              {projects.map((pr) => (
                <CommandItem
                  key={pr.id}
                  value={`project ${pr.name} ${pr.goal}`}
                  onSelect={() => {
                    setOpen(false);
                    go(admin ? { tab: "projects", projectId: pr.id } : { teamTab: "team" });
                  }}
                >
                  <span className="truncate font-medium">{pr.name}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          <CommandGroup heading="Tasks">
            {tasks.map((t) => (
              <CommandItem
                key={t.id}
                value={`task ${t.title} ${m.person(t.person_id)?.name ?? ""} ${m.where(t)} ${t.id}`}
                onSelect={() => openTask(t)}
              >
                <div className="min-w-0">
                  <div
                    className={
                      isOpen(t) ? "truncate" : "truncate text-muted-foreground line-through"
                    }
                  >
                    {t.title}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {admin && `${m.person(t.person_id)?.name ?? "Unassigned"} · `}
                    {m.where(t)} · {m.dueText(t)}
                  </div>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </>
  );
}
