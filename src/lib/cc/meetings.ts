// Meeting transcripts → tasks. The database sends each new transcript to n8n, which asks Claude for the action
// items and writes them back (cc_meeting_result). This file reads meetings and turns reviewed suggestions into tasks.

import type { SupabaseClient } from "@supabase/supabase-js";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { createTask, type Actor } from "./data";
import type { Task } from "./types";

const db = supabase as unknown as SupabaseClient;

export interface Suggestion {
  title: string;
  details: string;
  person_id: string | null;
  owner_hint: string;
  due: string | null;
  priority: Task["priority"];
  quote: string;
  /** Set once a task was created from it (the task's id), or when the admin skipped it. */
  task_id?: string | null;
  skipped?: boolean;
}

export interface Meeting {
  id: string;
  title: string;
  meeting_date: string;
  file_name: string;
  status: "processing" | "ready" | "failed" | "done";
  error: string | null;
  summary: string | null;
  suggestions: Suggestion[] | null;
  sent_at: string | null;
  processed_at: string | null;
  created_by: string;
  created_at: string;
}

export const MEETINGS_QUERY_KEY = ["command-centre-meetings"] as const;

export function useMeetings(enabled = true) {
  return useQuery({
    queryKey: MEETINGS_QUERY_KEY,
    enabled,
    queryFn: async () => {
      const { data, error } = await db
        .from("cc_meetings")
        .select(
          "id,title,meeting_date,file_name,status,error,summary,suggestions,sent_at,processed_at,created_by,created_at",
        )
        .order("created_at", { ascending: false })
        .limit(100);
      // Until the migration has run there's no table: show the page with a note instead of an error.
      return { ready: !error, meetings: (data ?? []) as Meeting[] };
    },
    // While a transcript is with n8n, check every few seconds for its suggestions.
    refetchInterval: (q) =>
      q.state.data?.meetings.some((m) => m.status === "processing") ? 4000 : false,
  });
}

function check(res: { error: { message: string } | null }) {
  if (res.error) throw new Error(res.error.message);
}

export async function addMeeting(
  a: Actor,
  m: { title: string; meeting_date: string; file_name: string; transcript: string },
) {
  const { data, error } = await db
    .from("cc_meetings")
    .insert({ ...m, created_by: a.byLabel })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

/** Send the transcript to n8n again (after an error, or to get fresh suggestions). */
export async function retryMeeting(id: string) {
  // The database sends a transcript when its status changes to "processing". A meeting stuck on
  // "processing" wouldn't change, so step it through "failed" first to make the change (and the send) happen.
  const now = () => new Date().toISOString();
  check(
    await db
      .from("cc_meetings")
      .update({ status: "failed", error: "Sending again…", updated_at: now() })
      .eq("id", id)
      .eq("status", "processing"),
  );
  check(
    await db.from("cc_meetings").update({ status: "processing", updated_at: now() }).eq("id", id),
  );
}

export async function deleteMeeting(id: string) {
  check(await db.from("cc_meetings").delete().eq("id", id));
}

/** Create the chosen tasks, then record on the meeting which suggestions became tasks and which were skipped. */
export async function createMeetingTasks(
  a: Actor,
  meeting: Meeting,
  edited: Suggestion[],
  chosen: boolean[],
  createdBy: string | null,
) {
  const next = edited.map((s) => ({ ...s }));
  for (let i = 0; i < next.length; i++) {
    const s = next[i];
    if (s.task_id) continue;
    if (!chosen[i]) {
      s.skipped = true;
      continue;
    }
    const from = `From the meeting "${meeting.title}" (${meeting.meeting_date})${s.quote ? `: "${s.quote}"` : ""}`;
    s.task_id = await createTask(
      a,
      {
        title: s.title.trim().slice(0, 300),
        description: [s.details.trim(), from].filter(Boolean).join("\n\n").slice(0, 4000),
        person_id: s.person_id,
        due: s.due,
        priority: s.priority,
        source: "meeting",
        meeting_id: meeting.id,
        created_by: createdBy,
      } as Partial<Task>,
      `Created from the meeting "${meeting.title}"`,
    );
    s.skipped = false;
  }
  const allHandled = next.every((s) => s.task_id || s.skipped);
  check(
    await db
      .from("cc_meetings")
      .update({
        suggestions: next,
        status: allHandled ? "done" : "ready",
        updated_at: new Date().toISOString(),
      })
      .eq("id", meeting.id),
  );
  return next.filter((s) => s.task_id).length;
}
