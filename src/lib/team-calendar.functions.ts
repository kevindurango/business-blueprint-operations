import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { teamEntrySchema } from "./team-entry-schema";

export const saveTeamEntryFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => teamEntrySchema.parse(data))
  .handler(async ({ data, context }) => {
    const result = await context.supabase.rpc("save_team_entry", {
      p_id: data.id ?? "",
      p_kind: data.kind, p_name: data.name, p_start: data.start, p_end: data.end,
      p_note: data.note, p_location: data.location,
      ...(data.ownerId ? { p_owner: data.ownerId } : {}),
    });
    if (result.error) throw new Error(result.error.message);
    // No owned sender domain exists yet. Do not silently claim that email was sent.
    // Wire the managed, fixed leave-approval template here after domain setup.
    return { entry: result.data, approvalEmailSent: false };
  });

export const deleteTeamEntryFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ id: z.string().min(1).max(200) }).parse(data))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("delete_team_entry", { p_id: data.id });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const reviewTeamLeaveFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ id: z.string().min(1).max(200), revision: z.number().int().positive(), decision: z.enum(["approved", "declined"]), note: z.string().max(500).optional() }).parse(data))
  .handler(async ({ data, context }) => {
    const base = { p_id: data.id, p_revision: data.revision, p_decision: data.decision };
    const note = data.note?.trim();
    if (note) {
      // With a reason: the 4-argument version (SQL 20261220_01). Before that SQL is run it doesn't exist yet, so
      // fall back to recording the decision without the reason.
      const rpc = context.supabase.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ error: { code?: string; message: string } | null }>;
      const withNote = await rpc.call(context.supabase, "review_team_leave", { ...base, p_note: note });
      if (!withNote.error) return { ok: true, noteSaved: true };
      if (withNote.error.code !== "PGRST202") throw new Error(withNote.error.message);
    }
    const { error } = await context.supabase.rpc("review_team_leave", base);
    if (error) throw new Error(error.message);
    return { ok: true, noteSaved: !note };
  });

export const getTeamDirectoryFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.rpc("team_member_directory");
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const getLeaveReviewFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ id: z.string().min(1).max(200) }).parse(data))
  .handler(async ({ data, context }) => {
    const reviewer = await context.supabase.rpc("can_review_leave");
    if (!reviewer.data) throw new Error("Only Monica and Joshua can review leave requests.");
    const entry = await context.supabase.from("custom_events").select("id,person_name,date,end_date,description,revision,leave_status").eq("id", data.id).eq("team_kind", "leave").maybeSingle();
    if (entry.error) throw new Error(entry.error.message);
    return entry.data;
  });