// Leave allowance and conference blackout (database: db/migrations/20261211_07_leave_tracker.sql).
// Leave year: 1 July to 30 June. The first 5 working days (Mon–Fri) of leave in a year are unpaid; more is paid.
// Leave can't be booked from 7 days before a conference until it ends (admins can still add it).
import type { SupabaseClient } from "@supabase/supabase-js";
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
  owner_id: string;
  person_name: string;
  year_start: string;
  year_end: string;
  approved_days: number;
  pending_days: number;
  unpaid_used: number;
  unpaid_left: number;
  paid_days: number;
}

export async function leavePreview(owner: string | null, start: string, end: string, exclude?: string) {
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
  const f = (d: Date) => d.toLocaleDateString("en-AU", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
  return `${f(s)} – ${f(e)}`;
}

export function fmtDay(d: string) {
  return new Date(d + "T00:00:00Z").toLocaleDateString("en-AU", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
}
