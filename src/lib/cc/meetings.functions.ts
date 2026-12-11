import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/* Sends a meeting's transcript (an admin's team meeting, or someone's own meeting) to the n8n workflow, from the app's server (never the browser, which would expose
   the webhook secret). The address and secret are Vercel environment variables:
     N8N_MEETING_WEBHOOK_URL     the webhook node's Production URL
     N8N_MEETING_WEBHOOK_SECRET  optional: the value of the webhook's Header Auth credential (header x-webhook-secret).
                                 Leave it out only if the webhook node's Authentication is None.
   n8n sends the tasks back to cc_meeting_reply() with the one-time reply code included here, so it needs only the
   project's publishable key, not the secret key.
   The caller's own Supabase session does the reads and writes, so only admins can send (cc_meetings is admins only).
   n8n's answer comes straight back: a wrong secret or address shows on the meeting at once. */

const HINT: Record<number, string> = {
  401: "the webhook expects a secret: N8N_MEETING_WEBHOOK_SECRET is missing or doesn't match its Header Auth",
  403: "the webhook expects a secret: N8N_MEETING_WEBHOOK_SECRET is missing or doesn't match its Header Auth",
  404: "the workflow isn't active in n8n, or the address is wrong",
};

export const sendMeetingFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().min(1).max(100) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = context.supabase as unknown as SupabaseClient;
    const admin = !!(await db.rpc("cc_is_admin")).data;

    // Only touch a meeting that's waiting to be sent, so a fast answer from n8n is never overwritten.
    const mark = async (fields: Record<string, unknown>) =>
      db
        .from("cc_meetings")
        .update({ ...fields, updated_at: new Date().toISOString() })
        .eq("id", data.id)
        .eq("status", "processing");
    const fail = async (error: string) => {
      await mark({ status: "failed", error: error.slice(0, 1000) });
      return { ok: false as const, error };
    };

    const url = process.env["N8N_MEETING_WEBHOOK_URL"]?.trim();
    const secret = process.env["N8N_MEETING_WEBHOOK_SECRET"]?.trim();
    if (!url)
      return fail(
        "The app isn't connected to n8n yet: add N8N_MEETING_WEBHOOK_URL in Vercel (Settings → Environment Variables), then redeploy.",
      );

    // Row-level security: admins read any meeting, team members only their own.
    const meeting = await db
      .from("cc_meetings")
      .select("id,title,meeting_date,transcript,scope,owner_person")
      .eq("id", data.id)
      .maybeSingle();
    if (meeting.error) throw new Error(meeting.error.message);
    const mt = meeting.data;
    if (!mt) throw new Error("Meeting not found.");
    const own = mt.scope === "self";
    if (!own && !admin) throw new Error("Only admins can send team meetings.");
    const [people, roles] = await Promise.all([
      db.from("cc_people").select("id,name,role_title,active"),
      db.from("cc_roles").select("title,sort,active,person_id,backup_person_id"),
    ]);
    if (people.error) throw new Error(people.error.message);
    type Role = {
      title: string;
      sort: number;
      active: boolean;
      person_id: string | null;
      backup_person_id: string | null;
    };
    const activeRoles = ((roles.data ?? []) as Role[])
      .filter((r) => r.active)
      .sort((a, b) => a.sort - b.sort);
    type P = { id: string; name: string; role_title: string | null; active: boolean | null };
    const team = ((people.data ?? []) as P[])
      .filter((p) => p.active !== false && (!own || p.id === mt.owner_person))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((p) => ({
        id: p.id,
        name: p.name,
        title: p.role_title ?? "",
        roles: activeRoles
          .filter((r) => r.person_id === p.id || r.backup_person_id === p.id)
          .map((r) => r.title),
      }));

    // One-time reply code: n8n sends it back with the tasks (cc_meeting_reply); only its hash is stored.
    const replyToken = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    const hash = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(replyToken))),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
    const saved = await mark({ reply_token_hash: hash });
    if (saved.error) throw new Error(saved.error.message);

    const ownerName = team.find((p) => p.id === mt.owner_person)?.name ?? "The uploader";
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(secret ? { "x-webhook-secret": secret } : {}),
        },
        body: JSON.stringify({
          meeting_id: mt.id,
          title: mt.title,
          meeting_date: mt.meeting_date,
          // Someone's own meeting: ask only for their action items (the workflow's prompt is unchanged).
          transcript: own
            ? `[Note for the assistant: ${ownerName} uploaded this transcript to plan their own work. List only the action items ${ownerName} needs to do (things they agreed to or were asked to do), and give each one their id. Leave out everyone else's.]\n\n${mt.transcript}`
            : mt.transcript,
          people: team,
          reply_token: replyToken,
        }),
        signal: AbortSignal.timeout(20000),
      });
    } catch (e) {
      return fail(
        `Couldn't reach n8n (${e instanceof Error ? e.message : "no answer"}). Check N8N_MEETING_WEBHOOK_URL.`,
      );
    }
    if (!res.ok) {
      const body = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 200);
      return fail(
        `n8n answered ${res.status}${HINT[res.status] ? ` (${HINT[res.status]})` : ""}${body ? `: ${body}` : ""}`,
      );
    }
    await mark({ sent_at: new Date().toISOString(), error: null });
    return { ok: true as const };
  });
