import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { format, parseISO } from "date-fns";
import { useAuth } from "@/hooks/use-auth";
import { getLeaveReviewFn, reviewTeamLeaveFn } from "@/lib/team-calendar.functions";
import { confirmDecline } from "@/components/ConfirmHost";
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
  // loading → found / missing / failed. Never say "unavailable" before the request has actually loaded.
  const [phase, setPhase] = useState<"loading" | "found" | "missing" | "failed">("loading");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => {
    if (!user || !canReviewLeave || !search.id) return;
    setPhase("loading");
    void getReview({ data: { id: search.id } })
      .then((e) => {
        setEntry(e);
        setPhase(e ? "found" : "missing");
      })
      .catch(() => setPhase("failed"));
  };
  useEffect(load, [user, canReviewLeave, search.id, getReview]); // eslint-disable-line react-hooks/exhaustive-deps
  const decide = async (decision: "approved" | "declined") => {
    if (!entry) return;
    let note = "";
    if (decision === "declined") {
      const reason = await confirmDecline(entry.person_name ?? "this person");
      if (reason === false) return;
      note = reason;
    }
    setBusy(true);
    try {
      const res = await review({
        data: { id: entry.id, revision: search.revision ?? entry.revision, decision, note },
      });
      // Show the new status straight away (the page used to keep saying "pending").
      setEntry({ ...entry, leave_status: decision });
      setMessage(
        decision === "approved"
          ? `Approved. ${entry.person_name} has been notified.`
          : `Declined. ${entry.person_name} has been notified${note && res.noteSaved ? ", with your reason" : ""}.`,
      );
    } catch (err) {
      const text = err instanceof Error ? err.message : "";
      setMessage(
        /changed or already been reviewed/i.test(text)
          ? "This request was changed or already reviewed by someone else. Reload to see where it stands."
          : "Couldn't save your decision. Check your connection and try again.",
      );
      load();
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="mx-auto max-w-xl px-4 py-12 font-sans">
      <h1 className="bb-title text-4xl text-[#00254c]">
        Annual Leave <span className="bb-script normal-case">approval</span>
      </h1>
      {loading || (user && canReviewLeave && search.id && phase === "loading") ? (
        <p className="mt-4" role="status">
          Loading the request…
        </p>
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
          Only the leave reviewers can approve or decline leave. You're signed in as {user.email}.
        </p>
      ) : entry && phase === "found" ? (
        <div className="mt-6 grid gap-4">
          <h2 className="text-lg font-semibold">{entry.person_name}</h2>
          <p>
            {format(parseISO(entry.date), "d MMM yyyy")} –{" "}
            {format(parseISO(entry.end_date ?? entry.date), "d MMM yyyy")}
          </p>
          {entry.description && <p className="whitespace-pre-line">{entry.description}</p>}
          <p>
            Status:{" "}
            <b>
              {entry.leave_status === "pending"
                ? "Waiting for a decision"
                : entry.leave_status === "approved"
                  ? "Approved"
                  : entry.leave_status === "declined"
                    ? "Declined"
                    : entry.leave_status}
            </b>
          </p>
          {entry.leave_status === "pending" && (
            <div className="flex gap-2">
              {(["approved", "declined"] as const).map((decision) => (
                <Button
                  key={decision}
                  disabled={busy}
                  variant={decision === "approved" ? "default" : "outline"}
                  onClick={() => void decide(decision)}
                >
                  {decision === "approved" ? "Approve" : "Decline"}
                </Button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="mt-6 grid gap-3">
          <p>
            {!search.id
              ? "Open a leave request from the calendar or the email."
              : phase === "failed"
                ? "Couldn't load this request. Check your connection and try again."
                : "This request no longer exists. It may have been withdrawn or deleted."}
          </p>
          {phase === "failed" && (
            <Button variant="outline" className="w-fit" onClick={load}>
              Try again
            </Button>
          )}
        </div>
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
