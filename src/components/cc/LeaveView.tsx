// Command Centre › Team › Leave (admins): the leave year at a glance. Requests waiting for approval (Monica and
// Joshua can approve or decline here), each person's allowance (first 5 working days unpaid, then paid) and every
// request this leave year (1 July – 30 June) with its unpaid / paid split.

import { friendlyError } from "@/lib/friendly-error";
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { reviewTeamLeaveFn } from "@/lib/team-calendar.functions";
import { confirmDecline } from "@/components/ConfirmHost";
import { today } from "@/lib/cc/dates";
import {
  LEAVE_QUERY_KEY,
  UNPAID_DAYS,
  fmtDay,
  leaveYearLabel,
  useLeaveAdmin,
  type LeaveRequestRow,
} from "@/lib/leave";
import { Avatar, Empty, LoadingPage, Pill, Section } from "./bits";
import { HeroKpi, PageHero } from "./Hero";

const STATUS: Record<LeaveRequestRow["status"], [string, string]> = {
  pending: ["Pending", "cc-tone-warn"],
  approved: ["Approved", "cc-tone-done"],
  declined: ["Declined", "cc-tone-bad"],
};

const range = (r: LeaveRequestRow) =>
  r.start_date === r.end_date
    ? fmtDay(r.start_date)
    : `${fmtDay(r.start_date)} – ${fmtDay(r.end_date)}`;
const split = (r: LeaveRequestRow) =>
  r.status === "declined"
    ? "–"
    : [r.unpaid && `${r.unpaid} unpaid`, r.paid && `${r.paid} paid`].filter(Boolean).join(", ") ||
      "No working days";

/** 1 July of the leave year containing `d`. */
function yearStartOf(d: string) {
  const [y, m] = d.split("-").map(Number);
  return `${m >= 7 ? y : y - 1}-07-01`;
}

export function LeaveView() {
  const now = today();
  const [yearStart, setYearStart] = useState(yearStartOf(now));
  const q = useLeaveAdmin(yearStart);
  const qc = useQueryClient();
  const review = useServerFn(reviewTeamLeaveFn);
  const [busy, setBusy] = useState<string | null>(null);
  const data = q.data;
  const requests = data?.requests ?? [];
  const pending = requests
    .filter((r) => r.status === "pending")
    .sort((a, b) => a.start_date.localeCompare(b.start_date));
  const onLeaveToday = requests.filter(
    (r) => r.status === "approved" && r.start_date <= now && r.end_date >= now,
  );
  const upcoming = requests
    .filter(
      (r) => r.status === "approved" && r.start_date > now && r.start_date <= addDaysIso(now, 30),
    )
    .sort((a, b) => a.start_date.localeCompare(b.start_date));
  const approvedDays = (data?.tracker ?? []).reduce((n, r) => n + r.approved_days, 0);
  const noUnpaidLeft = (data?.tracker ?? []).filter((r) => r.unpaid_left === 0).length;
  const shift = (years: number) => setYearStart(`${Number(yearStart.slice(0, 4)) + years}-07-01`);
  const isCurrent = yearStart === yearStartOf(now);

  const decide = async (r: LeaveRequestRow, decision: "approved" | "declined") => {
    let note = "";
    if (decision === "declined") {
      const reason = await confirmDecline(r.person_name);
      if (reason === false) return;
      note = reason;
    }
    setBusy(r.id);
    try {
      const res = await review({ data: { id: r.id, revision: r.revision, decision, note } });
      toast.success(`${r.person_name}'s leave ${decision}. They've been notified.`, {
        description:
          note && !res.noteSaved
            ? "The reason wasn't saved: the database update 20261220_01 hasn't been run yet."
            : undefined,
      });
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save. Reload and try again."));
    } finally {
      setBusy(null);
      await qc.invalidateQueries({ queryKey: LEAVE_QUERY_KEY });
    }
  };

  const byPerson = useMemo(() => {
    const m = new Map<string, LeaveRequestRow[]>();
    for (const r of requests) m.set(r.person_name, [...(m.get(r.person_name) ?? []), r]);
    return m;
  }, [requests]);

  return (
    <div>
      <PageHero
        eyebrow={`Leave year ${leaveYearLabel(yearStart)}${isCurrent ? " (this year)" : ""}`}
        title="Who's away"
        sub={
          <span className="block max-w-3xl">
            Each person's first {UNPAID_DAYS} working days of leave in a leave year (1 July – 30
            June) are unpaid; any leave after that is paid. Leave can't be booked from a week before
            a conference until it ends.
          </span>
        }
        action={
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant="outline"
              aria-label="Previous leave year"
              onClick={() => shift(-1)}
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={isCurrent}
              onClick={() => setYearStart(yearStartOf(now))}
            >
              This year
            </Button>
            <Button
              size="sm"
              variant="outline"
              aria-label="Next leave year"
              onClick={() => shift(1)}
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        }
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <HeroKpi label="Waiting for approval" value={pending.length} tone="bad" />
          <HeroKpi label="On leave today" value={isCurrent ? onLeaveToday.length : 0} />
          <HeroKpi label="Working days approved" value={approvedDays} />
          <HeroKpi label="No unpaid days left" value={noUnpaidLeft} />
        </div>
      </PageHero>

      {q.isLoading ? (
        <LoadingPage />
      ) : q.isError ? (
        <Empty>
          Couldn't load leave. Check your connection, then{" "}
          <button
            type="button"
            className="font-semibold text-[var(--bb-blue)] underline"
            onClick={() => void q.refetch()}
          >
            try again
          </button>
          .
        </Empty>
      ) : !data?.ready ? (
        <Empty>
          Leave tracking isn't set up in the database yet. An admin needs to run the leave update
          (20261211_07 and 20261211_08).
        </Empty>
      ) : (
        <>
          <Section
            title="Waiting for approval"
            count={pending.length}
            accent="bad"
            description={
              data.canReview
                ? "Approve or decline here, in the calendar, or by replying to the email. The requester is notified."
                : "Monica and Joshua approve leave (here, in the calendar or by replying to the email)."
            }
          >
            {pending.length ? (
              <ul className="divide-y divide-border">
                {pending.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-3 py-3">
                    <Avatar name={r.person_name} size={30} />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium">{r.person_name}</div>
                      <div className="text-sm text-muted-foreground">
                        {range(r)} · {r.working_days} working day{r.working_days === 1 ? "" : "s"} (
                        {split(r)}){r.note ? ` · ${r.note}` : ""}
                      </div>
                    </div>
                    {data.canReview && (
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          disabled={busy === r.id}
                          onClick={() => void decide(r, "approved")}
                        >
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy === r.id}
                          onClick={() => void decide(r, "declined")}
                        >
                          Decline
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Nothing waiting.</p>
            )}
          </Section>

          {isCurrent && (onLeaveToday.length > 0 || upcoming.length > 0) && (
            <Section
              title="Away now and in the next 30 days"
              count={onLeaveToday.length + upcoming.length}
            >
              <ul className="divide-y divide-border">
                {[...onLeaveToday, ...upcoming].map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                    <Avatar name={r.person_name} size={24} />
                    <span className="font-medium">{r.person_name}</span>
                    <span className="text-muted-foreground">{range(r)}</span>
                    {r.start_date <= now && (
                      <Pill className="cc-tone-progress">On leave today</Pill>
                    )}
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section
            title="Leave tracker"
            count={data.tracker.length}
            description={`Approved working days this leave year. Unpaid: the first ${UNPAID_DAYS}; paid: anything after. Pending requests are shown separately.`}
          >
            {data.tracker.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="py-2 pr-3 font-semibold">Team member</th>
                      <th className="py-2 pr-3 font-semibold">Unpaid used</th>
                      <th className="py-2 pr-3 font-semibold">Unpaid left</th>
                      <th className="py-2 pr-3 font-semibold">Paid days</th>
                      <th className="py-2 pr-3 font-semibold">Pending</th>
                      <th className="py-2 font-semibold">Requests</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.tracker.map((r) => (
                      <tr key={r.owner_id ?? r.person_name} className="border-b last:border-0">
                        <td className="py-2.5 pr-3">
                          <span className="inline-flex items-center gap-2 font-medium">
                            <Avatar name={r.person_name} size={24} />
                            {r.person_name}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3">
                          <span className="inline-flex items-center gap-2">
                            <span className="tabular-nums">
                              {r.unpaid_used} / {UNPAID_DAYS}
                            </span>
                            <span
                              className="h-1.5 w-16 overflow-hidden rounded-full bg-muted"
                              aria-hidden
                            >
                              <span
                                className={cn(
                                  "block h-full",
                                  r.unpaid_left
                                    ? "bg-[var(--bb-blue)]"
                                    : "bg-[var(--bb-orange-light)]",
                                )}
                                style={{ width: `${(r.unpaid_used / UNPAID_DAYS) * 100}%` }}
                              />
                            </span>
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 tabular-nums">
                          {r.unpaid_left || (
                            <span className="font-medium text-[var(--bb-warn-ink)]">
                              None: leave is paid
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 tabular-nums">{r.paid_days}</td>
                        <td className="py-2.5 pr-3 tabular-nums text-muted-foreground">
                          {r.pending_days || "–"}
                        </td>
                        <td className="py-2.5 tabular-nums text-muted-foreground">
                          {byPerson.get(r.person_name)?.length ?? 0}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No leave this leave year yet.</p>
            )}
          </Section>

          <Section
            title="All leave requests"
            count={requests.length}
            description="Newest dates first, including declined requests."
          >
            {requests.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="py-2 pr-3 font-semibold">Team member</th>
                      <th className="py-2 pr-3 font-semibold">Dates</th>
                      <th className="py-2 pr-3 font-semibold">Working days</th>
                      <th className="py-2 pr-3 font-semibold">Unpaid / paid</th>
                      <th className="py-2 pr-3 font-semibold">Status</th>
                      <th className="py-2 font-semibold">Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {requests.map((r) => (
                      <tr key={r.id} className="border-b align-top last:border-0">
                        <td className="py-2.5 pr-3 font-medium">{r.person_name}</td>
                        <td className="whitespace-nowrap py-2.5 pr-3">{range(r)}</td>
                        <td className="py-2.5 pr-3 tabular-nums">{r.working_days}</td>
                        <td className="py-2.5 pr-3">{split(r)}</td>
                        <td className="py-2.5 pr-3">
                          <Pill className={STATUS[r.status][1]}>{STATUS[r.status][0]}</Pill>
                        </td>
                        <td className="max-w-[18rem] py-2.5 text-muted-foreground">
                          {r.note || "–"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No leave requests this leave year.</p>
            )}
          </Section>
        </>
      )}
    </div>
  );
}

function addDaysIso(d: string, n: number) {
  const t = new Date(d + "T00:00:00Z");
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
