// Leave allowance and conference blackout (database: db/migrations/20261211_07_leave_tracker.sql).
// Leave year: 1 July to 30 June. The first 5 working days (Mon–Fri) of leave in a year are unpaid; more is paid.
// Leave can't be booked from 7 days before a conference until it ends (admins can still add it).
import type { SupabaseClient } from "@supabase/supabase-js";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as unknown as SupabaseClient;
export const UNPAID_DAYS = 5;

export interface LeavePreview {
  days: number;
  unpaid: number;
  paid: number;
  unpaid_left_after: number;
  year_start: string;
  conferences: { title: string; start: string; end: string }[];
  blocked: boolean;
}

export interface LeaveTrackerRow {
  owner_id: string | null;
  person_name: string;
  year_start: string;
  year_end: string;
  approved_days: number;
  pending_days: number;
  unpaid_used: number;
  unpaid_left: number;
  paid_days: number;
}

export async function leavePreview(
  owner: string | null,
  start: string,
  end: string,
  exclude?: string,
) {
  const { data, error } = await db.rpc("leave_preview", {
    p_owner: owner,
    p_start: start,
    p_end: end,
    p_exclude: exclude ?? null,
  });
  if (error) throw new Error(error.message);
  return data as LeavePreview | null;
}

export async function leaveTracker(on?: string) {
  const { data, error } = await db.rpc("leave_tracker", on ? { p_on: on } : {});
  if (error) throw new Error(error.message);
  return (data ?? []) as LeaveTrackerRow[];
}

/** "1 Jul 2026 – 30 Jun 2027" */
export function leaveYearLabel(start: string) {
  const s = new Date(start + "T00:00:00Z");
  const e = new Date(Date.UTC(s.getUTCFullYear() + 1, 5, 30));
  const f = (d: Date) =>
    d.toLocaleDateString("en-AU", {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  return `${f(s)} – ${f(e)}`;
}

export function fmtDay(d: string) {
  return new Date(d + "T00:00:00Z").toLocaleDateString("en-AU", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

// ----- Admin panel (Command Centre › Team › Leave): db/migrations/20261211_08_leave_admin.sql -----

export interface LeaveRequestRow {
  id: string;
  owner_id: string | null;
  person_name: string;
  start_date: string;
  end_date: string;
  status: "pending" | "approved" | "declined";
  note: string;
  revision: number;
  working_days: number;
  unpaid: number;
  paid: number;
  created_at: string;
}

export const LEAVE_QUERY_KEY = ["leave-admin"] as const;

/** Leave tracker and every request for the leave year containing `on`; ready:false until the migration has run. */
export function useLeaveAdmin(on: string, enabled = true) {
  return useQuery({
    queryKey: [...LEAVE_QUERY_KEY, on],
    enabled,
    queryFn: async () => {
      const [tracker, requests, reviewer] = await Promise.all([
        db.rpc("leave_tracker", { p_on: on }),
        db.rpc("leave_requests", { p_on: on }),
        db.rpc("can_review_leave"),
      ]);
      // Not set up yet (the leave SQL hasn't been run) is different from failing to load: only the first is
      // "ready: false"; anything else is an error the page offers to retry.
      const missing = (e: { code?: string } | null) =>
        !!e && ["PGRST202", "42883"].includes(e.code ?? "");
      if (requests.error && !missing(requests.error)) throw new Error(requests.error.message);
      if (tracker.error && !missing(tracker.error)) throw new Error(tracker.error.message);
      return {
        ready: !requests.error,
        tracker: (tracker.data ?? []) as LeaveTrackerRow[],
        requests: (requests.data ?? []) as LeaveRequestRow[],
        canReview: !!reviewer.data,
      };
    },
  });
}

/** Working days from `start` to `end` that fall on Mon–Fri. */
export function workingDaysBetween(start: string, end: string) {
  let n = 0;
  for (
    let t = new Date(start + "T00:00:00Z");
    t <= new Date(end + "T00:00:00Z");
    t = new Date(t.getTime() + 864e5)
  )
    if (t.getUTCDay() % 6) n++;
  return n;
}
