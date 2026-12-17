// Leave tracker: per person, this leave year (1 July – 30 June): unpaid days used of 5, paid days, pending.
// Admins and leave reviewers see everyone; team members see their own line (the database decides).
import { friendlyError } from "@/lib/friendly-error";
import { useEffect, useState } from "react";
import { CalendarCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { leaveTracker, leaveYearLabel, UNPAID_DAYS, type LeaveTrackerRow } from "@/lib/leave";

export function LeaveTrackerButton() {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<LeaveTrackerRow[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    setRows(null);
    setError("");
    leaveTracker()
      .then(setRows)
      .catch((e) => setError(friendlyError(e, "Couldn't load the leave tracker. Check your connection and try again.")));
  }, [open]);
  const year = rows?.[0]?.year_start;
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <CalendarCheck className="size-4" />
        Leave tracker
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Leave tracker</DialogTitle>
            <DialogDescription>
              Leave year {year ? leaveYearLabel(year) : "1 July – 30 June"}. The first {UNPAID_DAYS} working days of
              leave are unpaid; any leave after that is paid. Approved leave is counted; pending requests are shown
              separately.
            </DialogDescription>
          </DialogHeader>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error.includes("leave_tracker") ? "The leave tracker needs the latest database update." : error}
            </p>
          ) : !rows ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : !rows.length ? (
            <p className="text-sm text-muted-foreground">No leave taken this leave year yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="py-2 pr-3 font-semibold">Team member</th>
                    <th className="py-2 pr-3 font-semibold">Unpaid used</th>
                    <th className="py-2 pr-3 font-semibold">Unpaid left</th>
                    <th className="py-2 pr-3 font-semibold">Paid days</th>
                    <th className="py-2 font-semibold">Pending</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.owner_id ?? r.person_name} className="border-b last:border-0">
                      <td className="py-2 pr-3 font-medium">{r.person_name}</td>
                      <td className="py-2 pr-3">
                        <div className="flex items-center gap-2">
                          <span className="tabular-nums">
                            {r.unpaid_used} / {UNPAID_DAYS}
                          </span>
                          <span className="h-1.5 w-16 overflow-hidden rounded-full bg-muted" aria-hidden>
                            <span
                              className={`block h-full ${r.unpaid_left ? "bg-primary" : "bg-amber-500"}`}
                              style={{ width: `${(r.unpaid_used / UNPAID_DAYS) * 100}%` }}
                            />
                          </span>
                        </div>
                      </td>
                      <td className="py-2 pr-3 tabular-nums">
                        {r.unpaid_left ? r.unpaid_left : <span className="font-medium text-amber-700">None: leave is paid</span>}
                      </td>
                      <td className="py-2 pr-3 tabular-nums">{r.paid_days}</td>
                      <td className="py-2 tabular-nums text-muted-foreground">{r.pending_days || "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
