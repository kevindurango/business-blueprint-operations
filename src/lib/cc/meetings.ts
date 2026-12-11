// Meeting transcripts → tasks. The app's server sends each new transcript to n8n (meetings.functions.ts), which
// finds the action items and writes them back (cc_meeting_result). This file reads meetings and turns reviewed
// suggestions into tasks.

import { sendMeetingFn } from "./meetings.functions";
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
  /** 'team': an admin's meeting (tasks for anyone). 'self': someone's own meeting (tasks only for them). */
  scope?: "team" | "self";
  owner_person?: string | null;
}

export const MEETINGS_QUERY_KEY = ["command-centre-meetings"] as const;

export function useMeetings(enabled = true) {
  return useQuery({
    queryKey: MEETINGS_QUERY_KEY,
    enabled,
    queryFn: async () => {
      const cols =
        "id,title,meeting_date,file_name,status,error,summary,suggestions,sent_at,processed_at,created_by,created_at";
      const load = (extra: string) =>
        db
          .from("cc_meetings")
          .select(cols + extra)
          .order("created_at", { ascending: false })
          .limit(100);
      // Before 20261211_05 has run there's no scope/owner: fall back to the admin-only columns.
      let res = await load(",scope,owner_person");
      if (res.error) res = await load("");
      // Until the first migration has run there's no table: show the page with a note instead of an error.
      return { ready: !res.error, meetings: (res.data ?? []) as unknown as Meeting[] };
    },
    // While a transcript is with n8n, check every few seconds for its suggestions.
    refetchInterval: (q) =>
      q.state.data?.meetings.some((m) => m.status === "processing") ? 4000 : false,
  });
}

function check(res: { error: { message: string } | null }) {
  if (res.error) throw new Error(res.error.message);
}

/** Send (or re-send) a meeting to n8n through the app's server. Returns n8n's error, if any. */
async function send(id: string) {
  const r = await sendMeetingFn({ data: { id } });
  return r.ok ? null : r.error;
}

/** Save the transcript and send it to n8n. Returns the meeting id and, if sending failed, why. */
export async function addMeeting(
  a: Actor,
  m: { title: string; meeting_date: string; file_name: string; transcript: string },
  own: { scope: "team" | "self"; ownerPerson: string | null },
) {
  const { data, error } = await db
    .from("cc_meetings")
    .insert({
      ...m,
      status: "processing",
      created_by: a.byLabel,
      scope: own.scope,
      owner_person: own.ownerPerson,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  const id = data.id as string;
  return { id, sendError: await send(id) };
}

/** Send the transcript to n8n again (after an error, or to get fresh suggestions). */
export async function retryMeeting(id: string) {
  check(
    await db
      .from("cc_meetings")
      .update({ status: "processing", error: null, updated_at: new Date().toISOString() })
      .eq("id", id),
  );
  const err = await send(id);
  if (err) throw new Error(err);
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
    const description = [s.details.trim(), from].filter(Boolean).join("\n\n").slice(0, 4000);
    if (meeting.scope === "self") {
      // Your own meeting: the task can only be yours (checked in the database).
      const res = await db.rpc("cc_add_my_meeting_task", {
        p_meeting: meeting.id,
        p_title: s.title.trim().slice(0, 300),
        p_description: description,
        p_due: s.due || null,
        p_priority: s.priority,
      });
      check(res);
      s.task_id = res.data as string;
      s.skipped = false;
      continue;
    }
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
