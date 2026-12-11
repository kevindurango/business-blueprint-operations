import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { format, parseISO } from "date-fns";
import { useAuth } from "@/hooks/use-auth";
import { getLeaveReviewFn, reviewTeamLeaveFn } from "@/lib/team-calendar.functions";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/leave-review")({
  validateSearch: (search) =>
    z
      .object({
        id: z.string().max(200).optional(),
        revision: z.coerce.number().int().positive().optional(),
        decision: z.enum(["approved", "declined"]).optional(),
      })
      .parse(search),
  head: () => ({
    meta: [
      { title: "Leave Approval — Business Blueprint Calendar" },
      { name: "description", content: "Review a Business Blueprint team annual leave request." },
      { property: "og:title", content: "Leave Approval — Business Blueprint Calendar" },
      {
        property: "og:description",
        content: "Review a Business Blueprint team annual leave request.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LeaveReview,
});
function LeaveReview() {
  const search = Route.useSearch();
  const { user, loading, canReviewLeave } = useAuth();
  const getReview = useServerFn(getLeaveReviewFn);
  const review = useServerFn(reviewTeamLeaveFn);
  const [entry, setEntry] = useState<Awaited<ReturnType<typeof getLeaveReviewFn>>>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!user || !canReviewLeave || !search.id) return;
    void getReview({ data: { id: search.id } })
      .then(setEntry)
      .catch((e: unknown) => setMessage(e instanceof Error ? e.message : "Could not load request"));
  }, [user, canReviewLeave, search.id, getReview]);
  return (
    <main className="mx-auto max-w-xl px-4 py-12 font-sans">
      <h1 className="bb-title text-4xl text-[#00254c]">
        Annual Leave <span className="bb-script normal-case">approval</span>
      </h1>
      {loading ? (
        <p className="mt-4">Loading…</p>
      ) : !user ? (
        <div className="mt-6 grid gap-4">
          <p>Sign in as Monica or Joshua to review this request.</p>
          <Button
            asChild
            onClick={() =>
              sessionStorage.setItem(
                "leave-review-return",
                window.location.pathname + window.location.search,
              )
            }
          >
            <Link to="/auth">Team sign in</Link>
          </Button>
        </div>
      ) : !canReviewLeave ? (
        <p className="mt-6 text-destructive">
          Only Monica and Joshua can approve or decline leave.
        </p>
      ) : entry ? (
        <div className="mt-6 grid gap-4">
          <h2 className="text-lg font-semibold">{entry.person_name}</h2>
          <p>
            {format(parseISO(entry.date), "d MMM yyyy")} –{" "}
            {format(parseISO(entry.end_date ?? entry.date), "d MMM yyyy")}
          </p>
          {entry.description && <p className="whitespace-pre-line">{entry.description}</p>}
          <p className="capitalize">{entry.leave_status}</p>
          {entry.leave_status === "pending" && !message && (
            <div className="flex gap-2">
              {(["approved", "declined"] as const).map((decision) => (
                <Button
                  key={decision}
                  disabled={busy}
                  variant={decision === "approved" ? "default" : "outline"}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await review({
                        data: {
                          id: entry.id,
                          revision: search.revision ?? entry.revision,
                          decision,
                        },
                      });
                      setMessage(`Leave ${decision}.`);
                    } catch (err) {
                      setMessage(err instanceof Error ? err.message : "Could not review request");
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {decision === "approved" ? "Approve" : "Decline"}
                </Button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <p className="mt-6">
          {search.id
            ? "Request unavailable or already reviewed."
            : "Open a leave request from the calendar."}
        </p>
      )}
      {message && (
        <p role="status" className="mt-4">
          {message}
        </p>
      )}
      <Button asChild variant="outline" className="mt-8">
        <Link to="/">Back to calendar</Link>
      </Button>
    </main>
  );
}
