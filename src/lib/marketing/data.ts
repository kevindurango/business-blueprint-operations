// Marketing Content Calendar: types, loading and actions. Everything goes through Supabase, where the access
// rules and the workflow are enforced (db/migrations/20261218_01_marketing_calendar.sql); the screens only
// hide what someone can't do anyway.
import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetch-all";
import { CC_QUERY_KEY } from "@/lib/cc/data";

const db = supabase as unknown as SupabaseClient;
export const MK_QUERY_KEY = ["marketing"] as const;

export { useMarketingLevel, type MkLevel } from "./level";
import type { MkLevel } from "./level";

export const STATUSES = [
  { id: "idea", label: "Idea", tone: "bg-slate-100 text-slate-700", dot: "#94a3b8" },
  { id: "planned", label: "Planned", tone: "bg-indigo-50 text-indigo-800", dot: "#6366f1" },
  { id: "briefing", label: "Briefing", tone: "bg-violet-50 text-violet-800", dot: "#8b5cf6" },
  { id: "in_production", label: "In production", tone: "bg-sky-100 text-sky-900", dot: "#0077C1" },
  {
    id: "internal_review",
    label: "Internal review",
    tone: "bg-amber-100 text-amber-900",
    dot: "#f59e0b",
  },
  {
    id: "revisions_required",
    label: "Revisions required",
    tone: "bg-orange-100 text-orange-900",
    dot: "#F15B43",
  },
  { id: "approved", label: "Approved", tone: "bg-emerald-100 text-emerald-900", dot: "#16a34a" },
  {
    id: "ready_to_schedule",
    label: "Ready to schedule",
    tone: "bg-fuchsia-100 text-fuchsia-900",
    dot: "#d946ef",
  },
  { id: "scheduled", label: "Scheduled", tone: "bg-teal-100 text-teal-900", dot: "#00BDDD" },
  { id: "published", label: "Published", tone: "bg-green-700 text-white", dot: "#15803d" },
  { id: "archived", label: "Archived", tone: "bg-slate-200 text-slate-600", dot: "#64748b" },
] as const;
export type MkStatus = (typeof STATUSES)[number]["id"];
export const statusOf = (id: string) => STATUSES.find((s) => s.id === id) ?? STATUSES[0];
/** Before review: the stages anyone working on a piece can move it between. */
export const PLANNING: MkStatus[] = ["idea", "planned", "briefing", "in_production"];

export const PRIORITIES = [
  { id: "low", label: "Low" },
  { id: "medium", label: "Medium" },
  { id: "high", label: "High" },
  { id: "urgent", label: "Urgent" },
] as const;
export type MkPriority = (typeof PRIORITIES)[number]["id"];

/** Suggestions for the free-text fields (people can type their own). */
export const CONTENT_TYPES = [
  "Social post",
  "Reel / short video",
  "Story",
  "Carousel",
  "Video",
  "Email",
  "Blog article",
  "Newsletter",
  "Ad",
  "Graphic",
  "Other",
];
export const CATEGORIES = [
  "Event promotion",
  "Brand awareness",
  "Education",
  "Member success",
  "Community",
  "Announcement",
  "Sales",
];
export const FORMATS = ["Image", "Video", "Carousel", "Text", "Email", "Article", "Live"];
export const TIME_ZONES = ["Australia/Sydney", "Asia/Manila", "Pacific/Auckland"];
export const TZ_LABEL: Record<string, string> = {
  "Australia/Sydney": "Sydney",
  "Asia/Manila": "Manila",
  "Pacific/Auckland": "Auckland",
};

export interface MkMember {
  person_id: string;
  level: MkLevel;
}
export interface MkPlatform {
  id: string;
  label: string;
  sort: number;
  active: boolean;
}
export interface MkCampaign {
  id: string;
  name: string;
  description: string;
  objective: string;
  audience: string;
  start_date: string | null;
  end_date: string | null;
  status: "planning" | "active" | "completed" | "archived";
  owner_id: string | null;
  project_id: string | null;
  performance: string;
  created_at: string;
}
export interface MkContent {
  id: string;
  title: string;
  description: string;
  campaign_id: string | null;
  content_type: string;
  category: string;
  audience: string;
  objective: string;
  priority: MkPriority;
  publish_date: string | null;
  publish_time: string | null;
  time_zone: string;
  format: string;
  publish_url: string;
  caption: string;
  headline: string;
  hashtags: string;
  cta: string;
  brief: string;
  reference_links: string;
  creative_direction: string;
  assignee_id: string | null;
  reviewer_id: string | null;
  approver_id: string | null;
  due_date: string | null;
  status: MkStatus;
  revision: number;
  published_at: string | null;
  task_id: string | null;
  review_task_id: string | null;
  source_task_id: string | null;
  created_by: string | null;
  created_by_label: string;
  created_at: string;
  updated_at: string;
  /** Video intake: who uploaded it (to Google Drive) and the file's Drive details. */
  uploaded_by: string | null;
  uploaded_at: string | null;
  editor_notes: string;
  drive_file_id: string | null;
  drive_web_view_link: string | null;
  drive_thumbnail_link: string | null;
  drive_file_name: string | null;
  drive_mime_type: string | null;
  drive_file_size: number | null;
  /** Video version (1, then 2, 3… for each revised upload) and length in seconds. */
  video_version: number;
  video_seconds: number | null;
  /** The latest "Request Changes" (sent back to the editor in assignee_id). */
  change_notes: string;
  change_tag: ChangeTag | null;
  change_due: string | null;
  change_by: string | null;
  change_at: string | null;
}
export interface MkApproval {
  id: string;
  content_id: string;
  revision: number;
  action: "submitted" | "approved" | "revisions";
  by_label: string;
  by_person: string | null;
  feedback: string;
  at: string;
}
export interface MkActivity {
  id: string;
  content_id: string | null;
  action: string;
  field: string | null;
  old_value: string | null;
  new_value: string | null;
  by_label: string;
  at: string;
}
export interface MkComment {
  id: string;
  content_id: string;
  person_id: string | null;
  by_label: string;
  text: string;
  at: string;
}
export interface MkAttachment {
  id: string;
  content_id: string;
  kind: "file" | "link";
  name: string;
  url: string | null;
  file_path: string | null;
  file_size: number | null;
  file_type: string | null;
  added_by: string | null;
  by_label: string;
  at: string;
}
export interface MkPerson {
  id: string;
  name: string;
  role_title: string;
  active: boolean;
}
export interface MkEventTask {
  id: string;
  title: string;
  due: string;
  status: string;
  component: string;
  person_id: string | null;
  person_name: string | null;
  project_id: string | null;
  project_name: string | null;
  planned: string | null;
}

export const CONTENT_FIELDS =
  "id,title,description,campaign_id,content_type,category,audience,objective,priority,publish_date,publish_time,time_zone,format,publish_url,caption,headline,hashtags,cta,brief,reference_links,creative_direction,assignee_id,reviewer_id,approver_id,due_date,status,revision,published_at,task_id,review_task_id,source_task_id,created_by,created_by_label,created_at,updated_at,uploaded_by,uploaded_at,editor_notes,drive_file_id,drive_web_view_link,drive_thumbnail_link,drive_file_name,drive_mime_type,drive_file_size,video_version,video_seconds,change_notes,change_tag,change_due,change_by,change_at";

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}
type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;
const rows = async <T>(table: string, select: string, order = "id") =>
  check(
    await fetchAll<T>(
      (from, to) =>
        db.from(table).select(select).order(order).range(from, to) as unknown as Page<T>,
      1000,
      4,
      `mk:${table}`,
    ),
  );

async function loadMarketing() {
  const [
    level,
    members,
    platforms,
    campaigns,
    content,
    links,
    collabs,
    approvals,
    comments,
    attachments,
    people,
    me,
  ] = await Promise.all([
    db.rpc("marketing_level").then((r) => check(r) as MkLevel | null),
    rows<MkMember>("marketing_members", "person_id,level", "person_id"),
    rows<MkPlatform>("marketing_platforms", "id,label,sort,active", "sort"),
    rows<MkCampaign>(
      "marketing_campaigns",
      "id,name,description,objective,audience,start_date,end_date,status,owner_id,project_id,performance,created_at",
      "name",
    ),
    rows<MkContent>("marketing_content", CONTENT_FIELDS, "publish_date"),
    rows<{ content_id: string; platform_id: string }>(
      "marketing_content_platforms",
      "content_id,platform_id",
      "content_id",
    ),
    rows<{ content_id: string; person_id: string }>(
      "marketing_collaborators",
      "content_id,person_id",
      "content_id",
    ),
    rows<MkApproval>(
      "marketing_approvals",
      "id,content_id,revision,action,by_label,by_person,feedback,at",
      "at",
    ),
    rows<MkComment>("marketing_comments", "id,content_id,person_id,by_label,text,at", "at"),
    rows<MkAttachment>(
      "marketing_attachments",
      "id,content_id,kind,name,url,file_path,file_size,file_type,added_by,by_label,at",
      "at",
    ),
    rows<MkPerson>("cc_people", "id,name,role_title,active", "name"),
    db.rpc("cc_my_person").then((r) => (r.data as string | null) ?? null),
  ]);
  const platformsOf = new Map<string, string[]>();
  for (const l of links)
    platformsOf.set(l.content_id, [...(platformsOf.get(l.content_id) ?? []), l.platform_id]);
  const collaboratorsOf = new Map<string, string[]>();
  for (const c of collabs)
    collaboratorsOf.set(c.content_id, [...(collaboratorsOf.get(c.content_id) ?? []), c.person_id]);
  return {
    level,
    members,
    platforms,
    campaigns,
    content,
    platformsOf,
    collaboratorsOf,
    approvals,
    comments,
    attachments,
    people,
    me,
  };
}
export type MkData = Awaited<ReturnType<typeof loadMarketing>>;

export function useMarketing(enabled: boolean) {
  // Live updates refresh it at once (useMarketingLive); this is the fallback when they're unavailable.
  return useQuery({
    queryKey: MK_QUERY_KEY,
    queryFn: loadMarketing,
    enabled,
    staleTime: 15_000,
    refetchInterval: 30_000,
  });
}

/** Event workflow content (social, email, graphics, video steps) between two dates. */
export function useEventContent(from: string, to: string, enabled: boolean) {
  return useQuery({
    queryKey: [...MK_QUERY_KEY, "event-tasks", from, to],
    enabled,
    staleTime: 60_000,
    queryFn: async () =>
      (check(await db.rpc("marketing_event_tasks", { p_from: from, p_to: to })) as MkEventTask[]) ??
      [],
  });
}

/** Refresh Marketing (and, in the background, the Command Centre, whose tasks follow Marketing content: nothing
 *  waits for that one). */
export function useMkRefresh() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: CC_QUERY_KEY, exact: true });
    return qc.invalidateQueries({ queryKey: MK_QUERY_KEY });
  };
}

/** The on-screen change for a content edit (before the database answers). */
export const patchContent =
  (id: string, change: Partial<MkContent>) =>
  (d: MkData): MkData => ({
    ...d,
    content: d.content.map((c) => (c.id === id ? { ...c, ...change } : c)),
  });

// ---------- Permissions (mirrors the database rules, to show only what works) ----------
export function canEdit(d: MkData, c: MkContent) {
  if (d.level === "manager") return true;
  if (d.level === "scheduler") return c.status !== "archived";
  if (d.level === "editor")
    return c.status === "ready_to_schedule" && !!d.me && c.uploaded_by === d.me;
  if (d.level !== "member" || c.status === "archived" || !d.me) return false;
  return (
    c.assignee_id === d.me ||
    c.created_by === d.me ||
    (d.collaboratorsOf.get(c.id) ?? []).includes(d.me)
  );
}
export function canReview(d: MkData, c: MkContent) {
  if (d.level === "manager" || d.level === "approver") return true;
  return !!d.me && (c.reviewer_id === d.me || c.approver_id === d.me);
}
export const canCreate = (d: MkData) => d.level === "manager" || d.level === "member";
/** Upload a video for scheduling ("+ New content" for video editors and managers). */
export const canSubmitVideo = (d: MkData) => d.level === "manager" || d.level === "editor";
/** The scheduling queue: schedulers and managers. */
export const canSchedule = (d: MkData) => d.level === "manager" || d.level === "scheduler";

// ---------- Actions ----------
export type ContentInput = Partial<
  Omit<
    MkContent,
    | "id"
    | "status"
    | "revision"
    | "published_at"
    | "task_id"
    | "review_task_id"
    | "source_task_id"
    | "created_by"
    | "created_by_label"
    | "created_at"
    | "updated_at"
  >
>;

export async function createContent(input: ContentInput, platforms: string[]) {
  const row = check(await db.from("marketing_content").insert(input).select("id").single()) as {
    id: string;
  };
  if (platforms.length)
    check(await db.rpc("marketing_set_platforms", { p_content: row.id, p_platforms: platforms }));
  return row.id;
}
export async function updateContent(id: string, patch: ContentInput) {
  const res = await db.from("marketing_content").update(patch).eq("id", id).select("id");
  check(res);
  if (!res.data?.length) throw new Error("You can't edit this content.");
}
export const setPlatforms = async (id: string, platforms: string[]) =>
  check(await db.rpc("marketing_set_platforms", { p_content: id, p_platforms: platforms }));
export const setCollaborators = async (id: string, people: string[]) =>
  check(await db.rpc("marketing_set_collaborators", { p_content: id, p_people: people }));
export const setStatus = async (id: string, to: MkStatus, note = "") =>
  check(await db.rpc("marketing_set_status", { p_content: id, p_to: to, p_note: note }));
export const submitForReview = async (id: string, note = "") =>
  check(await db.rpc("marketing_submit", { p_content: id, p_note: note }));
export const review = async (id: string, decision: "approved" | "revisions", feedback = "") =>
  check(
    await db.rpc("marketing_review", { p_content: id, p_decision: decision, p_feedback: feedback }),
  );
export const publish = async (id: string, url = "", at: string | null = null) =>
  check(await db.rpc("marketing_publish", { p_content: id, p_url: url, p_at: at }));
export const archive = async (id: string, restore = false) =>
  check(await db.rpc("marketing_archive", { p_content: id, p_restore: restore }));
export const planFromTask = async (taskId: string) =>
  check(await db.rpc("marketing_plan_from_task", { p_task: taskId })) as string;

export async function addComment(contentId: string, me: string, text: string) {
  check(
    await db
      .from("marketing_comments")
      .insert({ content_id: contentId, person_id: me, text: text.trim() }),
  );
}
export const removeComment = async (id: string) =>
  check(await db.from("marketing_comments").delete().eq("id", id));

export async function addLink(contentId: string, name: string, url: string) {
  check(
    await db.rpc("marketing_add_attachment", {
      p_content: contentId,
      p_kind: "link",
      p_name: name || url,
      p_url: url,
      p_file_path: null,
      p_file_size: null,
      p_file_type: null,
    }),
  );
}
export const MAX_FILE_MB = 50;
export async function uploadFile(contentId: string, file: File) {
  if (file.size > MAX_FILE_MB * 1024 * 1024)
    throw new Error(
      `"${file.name}" is over ${MAX_FILE_MB} MB. Share large videos as a link (Drive, Frame.io) instead.`,
    );
  const safe = file.name.replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "file";
  const path = `${contentId}/${crypto.randomUUID().slice(0, 8)}-${safe}`;
  const up = await db.storage
    .from("marketing-files")
    .upload(path, file, { contentType: file.type || undefined });
  if (up.error) throw new Error(up.error.message);
  check(
    await db.rpc("marketing_add_attachment", {
      p_content: contentId,
      p_kind: "file",
      p_name: file.name,
      p_url: null,
      p_file_path: path,
      p_file_size: file.size,
      p_file_type: file.type || null,
    }),
  );
}
export async function removeAttachment(a: MkAttachment) {
  check(await db.from("marketing_attachments").delete().eq("id", a.id));
  if (a.file_path) await db.storage.from("marketing-files").remove([a.file_path]);
}
export async function fileUrl(path: string) {
  const r = await db.storage.from("marketing-files").createSignedUrl(path, 600);
  if (r.error) throw new Error(r.error.message);
  return r.data.signedUrl;
}

export type CampaignInput = Partial<Omit<MkCampaign, "id" | "created_at">>;
export async function saveCampaign(id: string | null, input: CampaignInput) {
  if (id)
    check(
      await db
        .from("marketing_campaigns")
        .update({ ...input, updated_at: new Date().toISOString() })
        .eq("id", id),
    );
  else check(await db.from("marketing_campaigns").insert(input));
}

export async function setMember(personId: string, level: MkLevel, byLabel: string) {
  check(
    await db.from("marketing_members").upsert({
      person_id: personId,
      level,
      added_by: byLabel,
      updated_at: new Date().toISOString(),
    }),
  );
}
export const removeMember = async (personId: string) =>
  check(await db.from("marketing_members").delete().eq("person_id", personId));
export async function savePlatform(p: {
  id: string;
  label: string;
  sort: number;
  active: boolean;
}) {
  check(await db.from("marketing_platforms").upsert(p));
}

export async function loadActivity(contentId: string) {
  return check(
    await db
      .from("marketing_activity")
      .select("id,content_id,action,field,old_value,new_value,by_label,at")
      .eq("content_id", contentId)
      .order("at", { ascending: false })
      .limit(200),
  ) as MkActivity[];
}

// ---------- Video intake and scheduling ----------
export interface DriveMeta {
  driveFileId: string;
  driveWebViewLink: string;
  thumbnailLink: string | null;
  fileName: string;
  mimeType: string;
  fileSize: number;
  /** Length of the video, read in the browser before uploading. */
  durationSeconds?: number | null;
}
/** What content creators pick from when they upload. Each type has its own subfolder in the Marketing Drive
 *  folder (made the first time it's used). Older content keeps whatever type it had. */
export const UPLOAD_TYPES = [
  "Carousel",
  "Photos",
  "Graphics",
  "Graphic Quote",
  "Quote Reel",
  "Short Reel",
  "Long Form Reel",
  "Article Blog",
];
/** What the upload accepts: videos, images, PDFs, Word documents and ZIPs (e.g. a carousel's slides). */
export const UPLOAD_ACCEPT = "video/*,image/*,application/pdf,.doc,.docx,.zip";

export const submitUpload = async (
  title: string,
  contentType: string,
  notes: string,
  drive: DriveMeta,
) =>
  check(
    await db.rpc("marketing_submit_upload", {
      p_title: title,
      p_content_type: contentType,
      p_notes: notes,
      p_drive: drive,
    }),
  ) as string;
export const scheduleContent = async (
  id: string,
  date: string,
  time: string | null,
  timeZone: string,
  platforms: string[],
  caption: string,
) =>
  check(
    await db.rpc("marketing_schedule", {
      p_content: id,
      p_date: date,
      p_time: time,
      p_time_zone: timeZone,
      p_platforms: platforms,
      p_caption: caption,
    }),
  );
export const CHANGE_TAGS = [
  {
    id: "minor",
    label: "Minor tweak",
    tone: "bg-amber-100 text-amber-900",
    solid: "bg-amber-500 text-white",
  },
  {
    id: "reedit",
    label: "Re-edit",
    tone: "bg-orange-100 text-orange-900",
    solid: "bg-orange-600 text-white",
  },
  {
    id: "audio",
    label: "Audio/Captions",
    tone: "bg-sky-100 text-sky-900",
    solid: "bg-sky-600 text-white",
  },
  {
    id: "urgent",
    label: "Urgent",
    tone: "bg-red-100 text-red-900",
    solid: "bg-red-600 text-white",
  },
] as const;
export type ChangeTag = (typeof CHANGE_TAGS)[number]["id"];
export const changeTagOf = (id: string | null) => CHANGE_TAGS.find((t) => t.id === id);

/** Send a video back to an editor with change notes (schedulers and managers). */
export const requestChanges = async (
  id: string,
  notes: string,
  to: string | null,
  due: string | null,
  tag: ChangeTag,
) =>
  check(
    await db.rpc("marketing_request_changes", {
      p_content: id,
      p_notes: notes,
      p_to: to,
      p_due: due,
      p_tag: tag,
    }),
  );
/** Upload the revised version of a video that was sent back. */
export const submitRevision = async (id: string, notes: string, drive: DriveMeta) =>
  check(
    await db.rpc("marketing_submit_revision", { p_content: id, p_notes: notes, p_drive: drive }),
  );
/** Save the small preview picture made in the browser (best effort). */
export const setThumb = async (id: string, data: string) =>
  check(await db.rpc("marketing_set_thumb", { p_content: id, p_data: data }));

/** Preview pictures by content id (loaded apart from the content so the calendar stays light). */
export function useThumbs(enabled = true) {
  return useQuery({
    queryKey: [...MK_QUERY_KEY, "thumbs"],
    enabled,
    staleTime: 60_000,
    queryFn: async () => {
      const r = await db.from("marketing_video_thumbs").select("content_id,version,data");
      const map = new Map<string, { version: number; data: string }>();
      // Before the revisions SQL is run the table doesn't exist: no pictures.
      if (r.error) return map;
      for (const t of (r.data ?? []) as { content_id: string; version: number; data: string }[])
        map.set(t.content_id, { version: t.version, data: t.data });
      return map;
    },
  });
}

/** Who a video can be sent back to: video editors and Marketing managers. */
export const videoEditors = (d: MkData) =>
  d.people.filter(
    (p) =>
      p.active &&
      d.members.some(
        (m) => m.person_id === p.id && (m.level === "editor" || m.level === "manager"),
      ),
  );

export { canRevise, revisionsFor } from "./video";

export const unschedule = async (id: string) =>
  check(await db.rpc("marketing_unschedule", { p_content: id }));
/** Delete a posting from the queue (it moves to Archived, so it can be restored), or restore it. SQL 20261221_01. */
export const deleteQueued = async (id: string, restore = false) =>
  check(await db.rpc("marketing_delete_queued", { p_content: id, p_restore: restore }));

/** Who can delete this posting from the queue (the database checks the same). */
export function canDeleteQueued(d: MkData, c: MkContent) {
  if (c.status !== "ready_to_schedule" && c.status !== "scheduled") return false;
  if (d.level === "manager" || d.level === "scheduler") return true;
  return (
    d.level === "editor" && c.status === "ready_to_schedule" && !!d.me && c.uploaded_by === d.me
  );
}

/** A Drive file's preview page (works for anyone signed in to Google with access to the folder). */
export const drivePreview = (id: string) =>
  `https://drive.google.com/file/d/${encodeURIComponent(id)}/preview`;

export interface MkNotification {
  id: string;
  kind: string;
  content_id: string | null;
  text: string;
  read_at: string | null;
  created_at: string;
}
const NOTES_KEY = [...MK_QUERY_KEY, "notifications"] as const;
export function useNotifications(enabled: boolean) {
  return useQuery({
    queryKey: NOTES_KEY,
    enabled,
    staleTime: 10_000,
    refetchInterval: 30_000,
    queryFn: async () => {
      const r = await db
        .from("marketing_notifications")
        .select("id,kind,content_id,text,read_at,created_at")
        .order("created_at", { ascending: false })
        .limit(30);
      // Before the video intake SQL is run the table doesn't exist: no notifications.
      if (r.error) return [] as MkNotification[];
      return (r.data ?? []) as MkNotification[];
    },
  });
}
export const markRead = async (ids: string[] | null) =>
  check(await db.rpc("marketing_mark_read", { p_ids: ids }));

let liveChannels = 0;
/** Live updates: new submissions, scheduling and notifications refresh the screens without a reload. */
export function useMarketingLive(enabled: boolean) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(t);
      t = setTimeout(() => void qc.invalidateQueries({ queryKey: MK_QUERY_KEY }), 300);
    };
    // Each screen gets its own channel: Supabase hands back an existing channel with the same name, and adding
    // listeners to one that's already subscribed throws (the bell and the Marketing page both listen).
    // Live updates are a nice-to-have: if they fail, the 30-second refresh still keeps screens current.
    let ch: ReturnType<typeof db.channel> | undefined;
    try {
      ch = db
        .channel(`marketing-live-${++liveChannels}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "marketing_content" },
          refresh,
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "marketing_notifications" },
          refresh,
        )
        .subscribe();
    } catch (e) {
      console.warn("Marketing live updates unavailable", e);
    }
    return () => {
      clearTimeout(t);
      if (ch) void db.removeChannel(ch);
    };
  }, [enabled, qc]);
}
