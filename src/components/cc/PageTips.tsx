import { useEffect, useState } from "react";
import { Lightbulb } from "lucide-react";
import { HEAVY_LOAD, LOAD_DAYS } from "@/lib/cc/compute";
import { cn } from "@/lib/utils";
import type { AdminTab } from "./context";

/* One short tip per admin page, shown until the viewer clicks "Got it". Which tips were dismissed is a
   per-browser convenience kept in localStorage; without it the tips simply show again. */

const TIPS: Record<AdminTab, string> = {
  overview:
    "Start here each day. The checklist at the top shows what needs you and takes you straight to it; the rest of the page is the detail.",
  future:
    "Nothing to do here most days. These tasks already exist and join people's worklists on their start date. Check it when planning ahead.",
  projects:
    "Open a project to see its tasks by milestone, or switch to Board or Timeline to see progress at a glance. Event projects are made from the calendar: automatically for small and medium events, or when you approve a big one in Events.",
  events:
    "Events come straight from the calendar. Small and medium events with a finished workflow create their tasks by themselves; if an event moves or is cancelled, its tasks follow. Only big events wait for you, under To approve.",
  approve:
    "The one place to approve events. Only big events land here; each one's steps are already assigned by role.",
  "setup-workflows":
    "How each event type is handled: its tier, its workflow (or no workflow needed), and the steps that workflow creates. You come here when something changes, not every week.",
  meetings:
    "After a team meeting, upload the transcript. Check the suggested tasks, fix who and when, then create them.",
  recurring:
    "For work that comes back on a schedule, such as a weekly report. Set it up once and each repeat lands in the person's worklist by itself.",
  people:
    "Pick a person to see their tasks and load, or preview exactly what they see in their own worklist.",
  workload: `Check this before handing out new work. Heavy means ${HEAVY_LOAD} or more tasks due in the next ${LOAD_DAYS} days (overdue included); use Delegate to give work to someone lighter.`,
  "team-list":
    "Add a new team member here first, with their work email, so they can sign in and receive tasks.",
  leave:
    "Approve leave here or from the email. The tracker shows each person's unpaid days (the first 5 each July–June year) and paid days.",
  "mk-schedule":
    "Videos the editors have uploaded, waiting for a date. Drag one onto a day or click Schedule, then set the time, platforms and caption. Scheduling it counts as its approval.",
  "mk-submissions":
    "Upload finished content here (videos, photos, graphics, PDFs). Pick its type and it goes into the Schedule queue, filed in its type's Google Drive folder.",
  "mk-revisions":
    "Videos sent back to the editors with Request Changes. The editor uploads the next version (v2, v3…) and it goes straight back to the Schedule queue.",
  "mk-calendar":
    "Content by publish date. Drag a piece to another day to reschedule it, or use Board to move it between stages. Dashed items come from event workflows: Plan turns one into a content piece.",
  "mk-approvals":
    "Content waiting for review. Open a piece to see its caption and files, then approve it or request revisions (feedback is required).",
  "mk-campaigns":
    "Group content under a campaign, link it to its Command Centre project, and see it together in the calendar.",
  "mk-access":
    "Who can use Marketing, and at what level. Command Centre admins always have full access; everyone else is added here.",
  roles:
    "Roles decide who gets each workflow step. When someone changes jobs, update the role here and future event tasks follow.",
};

// Tips are closed by default and opened from the "?" button in the header (one click away on every page, without
// taking a row on each page). Open/closed is shared between the button and the tip.
let openTip = false;
const listeners = new Set<() => void>();
const setOpenTip = (on: boolean) => {
  openTip = on;
  listeners.forEach((l) => l());
};
function useTipOpen() {
  const [on, setOn] = useState(openTip);
  useEffect(() => {
    const l = () => setOn(openTip);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  return on;
}

/** Close the tip (when moving to another page). */
export function closeTip() {
  if (openTip) setOpenTip(false);
}

/** Open the current page's tip (the "How this page works" link on Home). */
export function resetTips() {
  setOpenTip(true);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/** The "?" button in the header: shows or hides this page's tip. */
export function PageTipButton({ tab }: { tab: AdminTab }) {
  const on = useTipOpen();
  if (!TIPS[tab]) return null;
  return (
    <button
      type="button"
      aria-label={on ? "Hide the tip for this page" : "How this page works"}
      aria-pressed={on}
      title="How this page works"
      onClick={() => setOpenTip(!on)}
      className={cn(
        "grid size-8 place-items-center rounded-full border text-[13px] font-bold transition",
        on
          ? "border-[var(--bb-aqua)] bg-[var(--bb-aqua)] text-[var(--bb-navy)]"
          : "border-white/20 text-[#cfe3f3] hover:bg-white/10 hover:text-white",
      )}
    >
      ?
    </button>
  );
}

export function PageTip({ tab }: { tab: AdminTab }) {
  const on = useTipOpen();
  if (!on || !TIPS[tab]) return null;
  return (
    <div
      role="note"
      className="relative mb-4 flex items-start gap-3 rounded-2xl border border-[var(--bb-aqua)]/40 bg-[#EAF8FC] px-4 py-3 text-sm text-[#00254c] shadow-sm"
    >
      <Lightbulb className="mt-0.5 size-4 shrink-0 text-[var(--bb-blue)]" />
      <p className="min-w-0 flex-1">{TIPS[tab]}</p>
      <button
        type="button"
        onClick={() => setOpenTip(false)}
        className="shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold text-[var(--bb-blue)] hover:bg-white"
      >
        Got it
      </button>
    </div>
  );
}
