import type { ReactNode } from "react";
import {
  CalendarCheck2,
  CalendarOff,
  CalendarSync,
  CircleAlert,
  MessagesSquare,
  Scale,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { today } from "@/lib/cc/dates";
import { useLeaveAdmin } from "@/lib/leave";
import { useMeetings } from "@/lib/cc/meetings";
import { useCc } from "./context";
import { useEventChanges } from "./EventChanges";
import { useEventsWaiting } from "./EventsWaiting";
import { resetTips } from "./PageTips";

/** Home's checklist: the few things that need an admin, each one click from where it's handled. */
export function StartHere({ attention }: { attention: number }) {
  const { m, actor, go } = useCc();
  const waiting = useEventsWaiting();
  const changes = useEventChanges();
  // This leave year (1 July – 30 June), as the Leave page and the Team count use.
  const t = today();
  const leave = useLeaveAdmin(
    `${+t.slice(5, 7) >= 7 ? +t.slice(0, 4) : +t.slice(0, 4) - 1}-07-01`,
    actor.isAdmin,
  );
  const leaveWaiting = (leave.data?.requests ?? []).filter((r) => r.status === "pending").length;
  const meetings = useMeetings(actor.isAdmin);
  const toReview = (meetings.data?.meetings ?? []).filter((x) => x.status === "ready").length;
  const heavy = m.people.filter((p) => m.loadLabel(m.stats(p.id).load)[1] === "heavy");
  const scrollTo = (id: string) =>
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

  const items: {
    icon: typeof CircleAlert;
    n: number | null;
    label: string;
    none: string;
    act: string;
    onClick: () => void;
    bad?: boolean;
  }[] = [
    {
      icon: CircleAlert,
      n: attention,
      label: "tasks need a look",
      none: "No tasks blocked, overdue or due soon",
      act: "See them",
      onClick: () => scrollTo("cc-attention"),
      bad: true,
    },
    {
      icon: CalendarCheck2,
      n: waiting ? waiting.length : null,
      label: waiting?.length === 1 ? "big event to approve" : "big events to approve",
      none: "No big events to approve",
      act: "Open To approve",
      onClick: () => go({ tab: "approve" }),
    },
    {
      icon: CalendarSync,
      n: changes ? changes.length : null,
      label: "event changes to check",
      none: "No calendar changes to check",
      act: "Check changes",
      onClick: () => go({ tab: "approve" }),
    },
    {
      icon: CalendarOff,
      n: leave.data ? leaveWaiting : null,
      label: leaveWaiting === 1 ? "leave request waiting" : "leave requests waiting",
      none: "No leave requests waiting",
      act: "Open Who's away",
      onClick: () => go({ tab: "leave" }),
    },
    {
      icon: MessagesSquare,
      n: meetings.data ? toReview : null,
      label: toReview === 1 ? "meeting with tasks to review" : "meetings with tasks to review",
      none: "No meeting tasks to review",
      act: "Open Meetings",
      onClick: () => go({ tab: "meetings" }),
    },
    {
      icon: Scale,
      n: heavy.length,
      label: heavy.length === 1 ? "person with a heavy load" : "people with a heavy load",
      none: "Nobody has a heavy load",
      act: "Open Workload",
      onClick: () => go({ tab: "workload" }),
    },
  ];
  const todo = items.filter((i) => i.n);

  return (
    <section
      aria-label="Start here"
      className="rounded-2xl bg-card p-4 shadow-[0_10px_30px_rgba(0,37,76,0.08)] sm:p-5"
    >
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="bb-heading text-[22px] leading-tight">Start here</h2>
        <p className="text-sm text-muted-foreground">
          {todo.length
            ? "Work through these, then you're done for today."
            : "All clear. Nothing needs you right now."}
        </p>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {items.map((i) => (
          <Item key={i.label} {...i} />
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted-foreground">
        New to the Command Centre? Where you work: Home, Projects, Events and Team; where you
        configure: Setup. The <b>?</b> button at the top explains whichever page you're on.{" "}
        <button
          type="button"
          onClick={resetTips}
          className="font-semibold text-[var(--bb-blue)] underline-offset-2 hover:underline"
        >
          How this page works
        </button>
      </p>
    </section>
  );
}

function Item({
  icon: Icon,
  n,
  label,
  none,
  act,
  onClick,
  bad,
}: {
  icon: typeof CircleAlert;
  n: number | null;
  label: string;
  none: string;
  act: string;
  onClick: () => void;
  bad?: boolean;
}): ReactNode {
  const on = !!n;
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        disabled={!on}
        className={cn(
          "flex h-full w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors",
          on
            ? bad
              ? "border-[var(--bb-orange-deep)]/40 bg-[#FFF3F0] hover:bg-[#FFE8E2]"
              : "border-[var(--bb-blue)]/30 bg-[#EEF6FC] hover:bg-[#E2F0FA]"
            : "border-border bg-muted/40 text-muted-foreground",
        )}
      >
        <Icon
          className={cn(
            "mt-0.5 size-5 shrink-0",
            on ? (bad ? "text-[var(--bb-orange-deep)]" : "text-[var(--bb-blue)]") : "",
          )}
        />
        <span className="min-w-0">
          {n === null ? (
            <span className="text-sm">Checking…</span>
          ) : on ? (
            <>
              <span className="block text-sm font-semibold text-foreground">
                <span className="bb-num text-xl tabular-nums">{n}</span> {label}
              </span>
              <span className="text-xs font-semibold text-[var(--bb-blue)]">{act} →</span>
            </>
          ) : (
            <span className="text-sm">✓ {none}</span>
          )}
        </span>
      </button>
    </li>
  );
}
