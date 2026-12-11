// "Needs your attention" pop-up: when someone opens their own worklist, a short list of what's left over or urgent.
// Shown once a day per person (per browser: "Got it" hides it until tomorrow, "Later" until the next visit).
// Nothing urgent, or an admin previewing someone else's worklist: no pop-up.

import { useEffect, useMemo, useState } from "react";
import { AlarmClock, Ban, CalendarClock, Flame } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { dayDiff } from "@/lib/cc/dates";
import { isOpen, late } from "@/lib/cc/compute";
import type { Person, Task } from "@/lib/cc/types";
import { useCc } from "./context";

const KEY = "cc.urgent.seen.";

type Group = {
  id: string;
  label: string;
  icon: typeof Flame;
  tone: string;
  tasks: Task[];
};

export function UrgentPopup({ p }: { p: Person }) {
  const { m, actor, go, nav } = useCc();
  const mine = p.id === m.data.myPersonId && !actor.onBehalfOf;

  const groups = useMemo<Group[]>(() => {
    // Only tasks they can act on now: open, not waiting for a previous step.
    const open = m.tasksOf(p.id).filter((t) => isOpen(t) && !m.isLocked(t));
    const used = new Set<string>();
    const take = (list: Task[]) => {
      const out = list.filter((t) => !used.has(t.id));
      out.forEach((t) => used.add(t.id));
      return out;
    };
    const byDue = (a: Task, b: Task) => (a.due ?? "9999").localeCompare(b.due ?? "9999");
    return [
      {
        id: "overdue",
        label: "Left over (overdue)",
        icon: AlarmClock,
        tone: "text-[#c23a24]",
        tasks: take(open.filter((t) => late(t) && !t.needs_confirmation).sort(byDue)),
      },
      {
        id: "blocked",
        label: "Blocked",
        icon: Ban,
        tone: "text-[#c23a24]",
        tasks: take(open.filter((t) => t.status === "blocked")),
      },
      {
        id: "today",
        label: "Due today",
        icon: CalendarClock,
        tone: "text-[#a8540a]",
        tasks: take(open.filter((t) => dayDiff(t.due) === 0)),
      },
      {
        id: "urgent",
        label: "Urgent",
        icon: Flame,
        tone: "text-[#b0115f]",
        // Critical at any time; high priority when it's due within a week.
        tasks: take(
          open
            .filter(
              (t) =>
                t.priority === "critical" ||
                (t.priority === "high" && (dayDiff(t.due) ?? 999) <= 7),
            )
            .sort(byDue),
        ),
      },
      {
        id: "confirm",
        label: "Past their date: confirm or update",
        icon: AlarmClock,
        tone: "text-[#a8540a]",
        tasks: take(open.filter((t) => late(t) && t.needs_confirmation).sort(byDue)),
      },
    ].filter((g) => g.tasks.length);
  }, [m, p.id]);

  const total = groups.reduce((n, g) => n + g.tasks.length, 0);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!mine || !total) return;
    let seen: string | null = null;
    try {
      seen = localStorage.getItem(KEY + p.id);
    } catch {
      /* no storage: show it */
    }
    if (seen !== m.now) setOpen(true);
    // Only decide once per visit (not again every time the data refreshes).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mine, p.id]);

  if (!mine || !total) return null;

  const gotIt = () => {
    try {
      localStorage.setItem(KEY + p.id, m.now);
    } catch {
      /* it shows again next time */
    }
    setOpen(false);
  };
  const goTo = (id: string) => {
    gotIt();
    if (nav.teamTab !== "mine") go({ teamTab: "mine" });
    setTimeout(() => {
      const el = document.getElementById(`task-${id}`) ?? document.getElementById("my-tasks");
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      el?.classList.add("cc-flash");
      setTimeout(() => el?.classList.remove("cc-flash"), 2000);
    }, 300);
  };

  const MAX = 4;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && setOpen(false)}>
      <DialogContent
        className="max-h-[85vh] overflow-y-auto sm:max-w-lg"
        // Don't put focus on the first task (it draws a heavy outline); keyboard users tab in as usual.
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className="bb-heading text-2xl text-[#00254c]">
            {total === 1 ? "1 task needs you" : `${total} tasks need you`}
          </DialogTitle>
          <DialogDescription>
            {groups.map((g) => `${g.tasks.length} ${g.label.toLowerCase()}`).join(" · ")}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {groups.map((g) => (
            <section key={g.id}>
              <h3
                className={cn(
                  "flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide",
                  g.tone,
                )}
              >
                <g.icon className="size-3.5" /> {g.label}
                <span className="font-normal text-muted-foreground">({g.tasks.length})</span>
              </h3>
              <ul className="mt-1.5 divide-y divide-border rounded-xl border border-border">
                {g.tasks.slice(0, MAX).map((t) => (
                  <li key={t.id}>
                    <button
                      type="button"
                      onClick={() => goTo(t.id)}
                      className="w-full px-3 py-2 text-left hover:bg-muted/60"
                    >
                      <span className="block text-sm font-medium leading-snug">{t.title}</span>
                      <span className="text-xs text-muted-foreground">
                        {m.dueText(t)}
                        {t.status === "blocked" && t.blocked_reason ? ` · ${t.blocked_reason}` : ""}
                      </span>
                    </button>
                  </li>
                ))}
                {g.tasks.length > MAX && (
                  <li className="px-3 py-2 text-xs text-muted-foreground">
                    and {g.tasks.length - MAX} more in My tasks
                  </li>
                )}
              </ul>
            </section>
          ))}
        </div>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="ghost" onClick={() => setOpen(false)}>
            Remind me later
          </Button>
          <Button
            className="rounded-full bg-gradient-to-r from-[#0077C1] to-[#00BDDD] text-white hover:opacity-95"
            onClick={() => goTo("")}
          >
            Got it, show my tasks
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
