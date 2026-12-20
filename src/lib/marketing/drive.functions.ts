import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/* Google Drive uploads for Marketing videos, through n8n (docs/n8n/n8n-marketing-drive-upload.json).
   The browser never talks to n8n (that would expose the webhook secret) and never holds Google credentials:
   this server function checks the caller may submit videos, then asks n8n to open a resumable upload session in
   the Marketing folder with n8n's own Google Drive login. n8n sends back the session address, and the browser
   uploads the file straight to Google in chunks; the video never passes through Vercel, n8n or Supabase.
   Vercel environment variables:
     N8N_MARKETING_DRIVE_URL     the n8n webhook's Production URL
     N8N_MARKETING_DRIVE_SECRET  the webhook's Header Auth value (header x-webhook-secret)
     MARKETING_DRIVE_FOLDER_ID   optional: the Drive folder to upload into (else the folder set in the n8n workflow) */

const HINT: Record<number, string> = {
  401: "the n8n webhook expects a secret: N8N_MARKETING_DRIVE_SECRET is missing or doesn't match",
  403: "the n8n webhook expects a secret: N8N_MARKETING_DRIVE_SECRET is missing or doesn't match",
  404: "the n8n workflow isn't active, or N8N_MARKETING_DRIVE_URL is wrong",
};

async function callN8n(body: Record<string, unknown>) {
  const url = process.env["N8N_MARKETING_DRIVE_URL"]?.trim();
  const secret = process.env["N8N_MARKETING_DRIVE_SECRET"]?.trim();
  if (!url)
    throw new Error(
      "Uploads aren't connected yet: add N8N_MARKETING_DRIVE_URL in Vercel (Settings → Environment Variables), then redeploy.",
    );
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(secret ? { "x-webhook-secret": secret } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) {
    throw new Error(
      `Couldn't reach n8n (${e instanceof Error ? e.message : "no answer"}). Try again.`,
    );
  }
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const why =
      (typeof json.error === "string" && json.error) || HINT[res.status] || text.slice(0, 200);
    throw new Error(`n8n answered ${res.status}${why ? `: ${why}` : ""}`);
  }
  return json;
}

async function requireLevel(db: SupabaseClient, levels: string[]) {
  const level = (await db.rpc("marketing_level")).data as string | null;
  if (!level || !levels.includes(level))
    throw new Error("Only video editors and Marketing managers can upload videos.");
}

/** A folder made for a multi-file upload, with a token that proves this server made it for this person. Uploads
 *  into a folder other than the Marketing folder are only accepted with that token, so nobody can point an upload
 *  (or a discard) at some other Drive folder the n8n account can reach. */
const parentSchema = z
  .object({ id: z.string().regex(/^[A-Za-z0-9_-]{10,200}$/), token: z.string().min(20).max(200) })
  .optional();

async function sign(text: string) {
  const secret = process.env["N8N_MARKETING_DRIVE_SECRET"]?.trim();
  if (!secret)
    throw new Error("Uploads aren't set up yet: add N8N_MARKETING_DRIVE_SECRET in Vercel.");
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(`marketing-folder:${secret}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(text)));
  return btoa(String.fromCharCode(...mac)).replace(/[+/=]/g, (c) =>
    c === "+" ? "-" : c === "/" ? "_" : "",
  );
}
const folderToken = (folderId: string, userId: string) => sign(`${folderId}:${userId}`);

/** The Drive folder to put an upload in: the Marketing folder, or a checked upload folder. */
async function targetFolder(parent: z.infer<typeof parentSchema>, userId: string) {
  if (!parent) return process.env["MARKETING_DRIVE_FOLDER_ID"]?.trim() || undefined;
  if ((await folderToken(parent.id, userId)) !== parent.token)
    throw new Error("That upload folder couldn't be checked. Start the upload again.");
  return parent.id;
}

const ALLOWED =
  /^(video|image)\/|^application\/(pdf|zip|x-zip-compressed|octet-stream|msword|vnd\.openxmlformats-officedocument\.wordprocessingml\.document)$/;

/** Opens a resumable Google Drive upload for one file; returns the session address the browser uploads to. */
export const startDriveUploadFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        name: z.string().trim().min(1).max(300),
        mimeType: z.string().max(200),
        size: z
          .number()
          .int()
          .positive()
          .max(20 * 1024 ** 3),
        origin: z.string().url().max(300),
        parent: parentSchema,
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireLevel(context.supabase as unknown as SupabaseClient, ["editor", "manager"]);
    const folderId = await targetFolder(data.parent, context.userId);
    const mimeType = data.mimeType || "application/octet-stream";
    if (!ALLOWED.test(mimeType))
      throw new Error("Upload a video, photo, graphic, PDF, Word document or ZIP.");
    const out = await callN8n({
      action: "start",
      name: data.name,
      mimeType,
      size: data.size,
      // Google only lets the browser upload to the session from the site that asked for it.
      origin: new URL(data.origin).origin,
      folderId,
    });
    const uploadUrl = typeof out.uploadUrl === "string" ? out.uploadUrl : "";
    const local =
      /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(uploadUrl) &&
      process.env["NODE_ENV"] !== "production";
    if (!/^https:\/\//.test(uploadUrl) && !local)
      throw new Error(
        "n8n didn't send back an upload link. Check the Google Drive login in the n8n workflow.",
      );
    return { uploadUrl };
  });

/** Moves a file we uploaded but didn't use (replaced, or the drawer was closed) to the Drive bin. */
export const discardDriveFileFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({ fileId: z.string().regex(/^[A-Za-z0-9_-]{10,200}$/), parent: parentSchema })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = context.supabase as unknown as SupabaseClient;
    await requireLevel(db, ["editor", "manager"]);
    const folderId = await targetFolder(data.parent, context.userId);
    // Never a file that's already on submitted content.
    const used = await db
      .from("marketing_content")
      .select("id")
      .eq("drive_file_id", data.fileId)
      .limit(1);
    if (used.data?.length) return { ok: false };
    // n8n only bins files that are in the Marketing folder.
    const out = await callN8n({ action: "discard", fileId: data.fileId, folderId });
    return { ok: out.ok === true };
  });

/** Makes a folder in the Marketing folder for several files submitted as one piece of content. */
export const createDriveFolderFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ name: z.string().trim().min(1).max(200) }).parse(d))
  .handler(async ({ data, context }) => {
    await requireLevel(context.supabase as unknown as SupabaseClient, ["editor", "manager"]);
    const name = data.name
      .replace(/[\\/<>:"|?*]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120);
    const out = await callN8n({
      action: "folder",
      name: name || "Upload",
      folderId: process.env["MARKETING_DRIVE_FOLDER_ID"]?.trim() || undefined,
    });
    const id = typeof out.id === "string" ? out.id : "";
    if (!/^[A-Za-z0-9_-]{10,200}$/.test(id))
      throw new Error(
        'n8n couldn\'t make the folder. Re-import the latest n8n workflow (it has a new "folder" step) and pick the Google login on it.',
      );
    const link =
      typeof out.webViewLink === "string" && /^https:\/\//.test(out.webViewLink)
        ? out.webViewLink
        : `https://drive.google.com/drive/folders/${id}`;
    return { id, webViewLink: link, token: await folderToken(id, context.userId) };
  });

/** Optional email / Slack alert to the schedulers (the in-app notification is made by the database). */
export const notifySchedulersFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ id: z.string().uuid(), origin: z.string().url().max(300) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    if (!process.env["N8N_MARKETING_DRIVE_URL"]?.trim()) return { ok: false };
    const db = context.supabase as unknown as SupabaseClient;
    const c = await db
      .from("marketing_content")
      .select("id,title,content_type,status,uploaded_by,drive_web_view_link")
      .eq("id", data.id)
      .maybeSingle();
    const row = c.data as {
      id: string;
      title: string;
      content_type: string;
      status: string;
      uploaded_by: string | null;
      drive_web_view_link: string | null;
    } | null;
    if (!row || row.status !== "ready_to_schedule") return { ok: false };
    const [who, schedulers] = await Promise.all([
      db
        .from("cc_people")
        .select("name")
        .eq("id", row.uploaded_by ?? "")
        .maybeSingle(),
      db.from("marketing_members").select("person_id,level").in("level", ["scheduler", "manager"]),
    ]);
    const ids = ((schedulers.data ?? []) as { person_id: string }[]).map((s) => s.person_id);
    const emails = ids.length
      ? (
          ((await db.from("cc_people").select("email").in("id", ids)).data ?? []) as {
            email: string | null;
          }[]
        )
          .map((p) => p.email)
          .filter(Boolean)
      : [];
    try {
      await callN8n({
        action: "notify",
        title: row.title,
        contentType: row.content_type,
        editor: (who.data as { name?: string } | null)?.name ?? "A video editor",
        driveLink: row.drive_web_view_link,
        link: `${new URL(data.origin).origin}/command?mk=${row.id}`,
        to: emails,
      });
      return { ok: true };
    } catch {
      // The alert is optional: the in-app notification has already been made.
      return { ok: false };
    }
  });

/** Files a submitted upload into its content type's subfolder in the Marketing folder (e.g. "Short Reel"), which
 *  n8n makes the first time it's needed. Best effort: if it fails, the file stays in the Marketing folder. */
export const fileByTypeFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    if (!process.env["N8N_MARKETING_DRIVE_URL"]?.trim()) return { ok: false };
    const db = context.supabase as unknown as SupabaseClient;
    const level = (await db.rpc("marketing_level")).data as string | null;
    if (!level || !["editor", "manager", "scheduler"].includes(level)) return { ok: false };
    const c = await db
      .from("marketing_content")
      .select("drive_file_id,content_type,uploaded_by")
      .eq("id", data.id)
      .maybeSingle();
    const row = c.data as {
      drive_file_id: string | null;
      content_type: string;
      uploaded_by: string | null;
    } | null;
    if (!row?.drive_file_id || !row.uploaded_by) return { ok: false };
    // Editors only file their own uploads.
    if (level === "editor" && (await db.rpc("cc_my_person")).data !== row.uploaded_by)
      return { ok: false };
    const folderName = row.content_type
      .replace(/[\\/'"<>|:*?]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60);
    if (!folderName) return { ok: false };
    try {
      await callN8n({
        action: "file",
        fileId: row.drive_file_id,
        contentType: folderName,
        folderId: process.env["MARKETING_DRIVE_FOLDER_ID"]?.trim() || undefined,
      });
      return { ok: true, folder: folderName };
    } catch (e) {
      return { ok: false, folder: folderName, error: fileErrorHint(e) };
    }
  });

/** Turns a failed filing into something a person can act on. */
function fileErrorHint(e: unknown) {
  const msg = (e instanceof Error ? e.message : String(e)).replace(/[.\s]+$/, "");
  if (/insufficient|permission|forbidden|cannotMove|teamDrive|shared ?drive/i.test(msg))
    return `${msg}. The n8n Google account can add files but not move them: on a Shared Drive it needs "Content manager" access (not "Contributor").`;
  if (/credential/i.test(msg))
    return `${msg}. In n8n, open the "Move it into the folder" step and choose the Google Drive credential.`;
  return msg;
}
