// Video intake (two roles):
//   Video editors: "+ New content" opens the submission drawer (title, content type, upload to Google Drive, notes),
//   and their first screen (Upload) is one big place to drop finished content, with what's waiting kept small below.
//   Schedulers: the Schedule view pairs the "Ready to schedule" queue with the calendar. Drag a card onto a day, or
//   open it, then set the publish date, time, platforms and caption and schedule it (that counts as its approval).
//   Or "Request Changes": it goes back to an editor's "Revisions Needed" list with notes, a due date and a priority
//   tag; the editor uploads the next version (v2, v3…) and it comes straight back to the queue.
import { friendlyError } from "@/lib/friendly-error";
import { confirmAction } from "@/components/ConfirmHost";
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { toast } from "sonner";
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  FileArchive,
  FileImage,
  FileText,
  FileVideo,
  Film,
  Play,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { fmtDate, fmtTime, plural, today } from "@/lib/cc/dates";
import { compactFieldClass, Empty, fieldClass, Section } from "@/components/cc/bits";
import {
  canDeleteQueued,
  canRevise,
  canSchedule,
  canSubmitVideo,
  CHANGE_TAGS,
  changeTagOf,
  deleteQueued,
  drivePreview,
  patchContent,
  requestChanges,
  revisionsFor,
  scheduleContent,
  setThumb,
  submitRevision,
  submitUpload,
  TIME_ZONES,
  TZ_LABEL,
  unschedule,
  updateContent,
  useThumbs,
  UPLOAD_ACCEPT,
  UPLOAD_TYPES,
  videoEditors,
  type ChangeTag,
  type MkContent,
  type MkData,
} from "@/lib/marketing/data";
import {
  discardDriveFileFn,
  fileByTypeFn,
  notifySchedulersFn,
} from "@/lib/marketing/drive.functions";
import {
  fmtBytes,
  fmtDuration,
  uploadToDrive,
  videoInfo,
  type DriveFile,
} from "@/lib/marketing/drive-upload";
import { MarketingCalendar } from "./Calendar";
import { useMkRun } from "./ContentPanel";
import {
  fromDrop,
  fromFolderInput,
  isUploadable,
  tidy,
  type Picked,
} from "@/lib/marketing/pick-files";
import { Field, MkStatusPill, personName, whenText } from "./parts";

const DEFAULT_TZ = "Australia/Sydney";

export function Pills({
  options,
  value,
  onChange,
  disabled,
  label,
}: {
  options: string[];
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={value === o}
          disabled={disabled}
          onClick={() => onChange(o)}
          className={cn(
            "h-8 rounded-full border px-3 text-sm transition",
            value === o
              ? "border-[var(--bb-blue)] bg-[var(--bb-blue)] text-white"
              : "border-border bg-card hover:bg-accent",
          )}
        >
          {o}
        </button>
      ))}
    </div>
  );
}

// ---------------- Submission drawer (video editors) ----------------
type Up = {
  file: File;
  progress: number;
  state: "uploading" | "done" | "failed";
  error?: string;
  drive?: DriveFile;
  /** Length and preview picture, read from the file in the browser. */
  info?: { seconds: number | null; thumb: string | null };
};

/** "+ New content" for video editors; with `revise`, uploading the next version of a video that was sent back. */
/** Moves an upload into its content type's Drive subfolder. If n8n or Google refuses, say so (the file is safe
 *  in the main Marketing folder) instead of failing silently. Returns true when it was filed. */
export async function fileIntoTypeFolder(id: string, quiet = false) {
  const r = await fileByTypeFn({ data: { id } }).catch((e: unknown) => ({
    ok: false as const,
    folder: "",
    error: e instanceof Error ? e.message : "No answer",
  }));
  if (r.ok) return true;
  if ("error" in r && r.error && !quiet)
    toast.warning(
      `Uploaded, but it couldn't be moved into the ${r.folder ? `"${r.folder}" ` : ""}folder, so it's in the main Marketing folder.`,
      { description: r.error, duration: 15000 },
    );
  return false;
}

export function SubmitDrawer({
  onClose,
  revise,
  d,
  initialFile,
}: {
  onClose: () => void;
  revise?: MkContent;
  d?: MkData;
  /** A file already chosen (dropped on the upload screen): start uploading it straight away. */
  initialFile?: File;
}) {
  const run = useMkRun();
  const [title, setTitle] = useState(revise?.title ?? "");
  const [type, setType] = useState(revise?.content_type ?? "");
  const [notes, setNotes] = useState("");
  const [showNotes, setShowNotes] = useState(false);
  const [up, setUp] = useState<Up | null>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const uploading = up?.state === "uploading";

  // Leaving the page mid-upload asks first.
  useEffect(() => {
    if (!uploading) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [uploading]);

  const discard = (u: Up | null) => {
    if (u?.drive)
      void discardDriveFileFn({ data: { fileId: u.drive.driveFileId } }).catch(() => {});
  };
  const start = (file: File) => {
    abort.current?.abort();
    discard(up);
    if (!isUploadable(file))
      return void toast.error("Choose a video, photo, graphic, PDF, Word document or ZIP.");
    const ctl = new AbortController();
    abort.current = ctl;
    const next: Up = { file, progress: 0, state: "uploading" };
    setUp(next);
    void videoInfo(file).then((info) => setUp((u) => (u && u.file === file ? { ...u, info } : u)));
    if (!title.trim())
      setTitle(
        file.name
          .replace(/\.[^.]+$/, "")
          .replace(/[_-]+/g, " ")
          .slice(0, 200),
      );
    uploadToDrive(file, {
      signal: ctl.signal,
      onProgress: (p) => setUp((u) => (u && u.file === file ? { ...u, progress: p } : u)),
    })
      .then((drive) =>
        setUp((u) => (u && u.file === file ? { ...u, state: "done", progress: 1, drive } : u)),
      )
      .catch((e: Error) => {
        if (e.name === "AbortError") return;
        setUp((u) =>
          u && u.file === file
            ? { ...u, state: "failed", error: friendlyError(e, "The upload failed. Try again.") }
            : u,
        );
      });
  };
  const started = useRef(false);
  useEffect(() => {
    if (initialFile && !started.current) {
      started.current = true;
      start(initialFile);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const cancel = () => {
    abort.current?.abort();
    discard(up);
    setUp(null);
  };
  const close = () => {
    if (uploading && !window.confirm("The file is still uploading. Close and cancel the upload?"))
      return;
    if (
      !uploading &&
      up?.drive &&
      !window.confirm("The file is uploaded but not submitted. Close and discard it?")
    )
      return;
    cancel();
    onClose();
  };
  const ready = title.trim() && type && up?.state === "done" && up.drive;
  const nextV = (revise?.video_version ?? 0) + 1;
  const submit = async () => {
    if (!ready) return;
    setBusy(true);
    let id = revise?.id ?? "";
    const drive = { ...up!.drive!, durationSeconds: up!.info?.seconds ?? null };
    const ok = await run(
      async () => {
        if (revise) await submitRevision(revise.id, notes, drive);
        else id = await submitUpload(title.trim(), type, notes, drive);
      },
      revise ? `v${nextV} sent back to the queue` : "Sent for scheduling",
    );
    setBusy(false);
    if (!ok) return;
    // The preview picture is a nice-to-have: never hold up the submission for it.
    if (up?.info?.thumb) void setThumb(id, up.info.thumb).catch(() => {});
    // Into its content type's subfolder in Drive (best effort: otherwise it stays in the Marketing folder).
    void fileIntoTypeFolder(id);
    void notifySchedulersFn({ data: { id, origin: window.location.origin } }).catch(() => {});
    setUp(null); // submitted: don't discard the file on close
    onClose();
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f) start(f);
  };

  return (
    <Sheet open onOpenChange={(o) => !o && close()}>
      <SheetContent
        className="cc-brand w-full overflow-y-auto sm:max-w-xl"
        onInteractOutside={(e) => uploading && e.preventDefault()}
      >
        <SheetHeader className="text-left">
          <SheetTitle className="text-xl">
            {revise ? `Upload revised version (v${nextV})` : "New content"}
          </SheetTitle>
          <SheetDescription>
            {revise
              ? `${revise.title} · ${revise.content_type}. It goes straight back to the scheduler's queue.`
              : "Upload the finished content. The scheduler sets the date, platforms and caption."}
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-5 px-4 pb-8">
          {revise && <ChangeNotes c={revise} d={d} />}
          {!revise && (
            <Field label="Title" htmlFor="mk-up-title">
              <input
                id="mk-up-title"
                className={fieldClass}
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Feb Conference teaser"
              />
            </Field>
          )}
          {!revise && (
            <Field label="Content type">
              <Pills label="Content type" options={UPLOAD_TYPES} value={type} onChange={setType} />
            </Field>
          )}
          <Field label={revise ? `Upload v${nextV} to Google Drive` : "Upload to Google Drive"}>
            {!up ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setOver(true);
                }}
                onDragLeave={() => setOver(false)}
                onDrop={onDrop}
                className={cn(
                  "flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center transition",
                  over ? "border-[var(--bb-blue)] bg-[var(--bb-blue)]/5" : "border-border",
                )}
              >
                <Upload className="size-7 text-muted-foreground" />
                <p className="text-sm">
                  {revise ? "Drag the revised file here" : "Drag the file here"}
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => input.current?.click()}
                >
                  Browse files
                </Button>
                <p className="text-xs text-muted-foreground">
                  Large files are fine: it uploads straight to the Marketing folder in Google Drive.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-border p-3">
                <div className="flex items-center gap-3">
                  {(() => {
                    const Icon = up.file.type.startsWith("image/")
                      ? FileImage
                      : up.file.type.startsWith("video/")
                        ? FileVideo
                        : /zip/i.test(up.file.type) || /\.zip$/i.test(up.file.name)
                          ? FileArchive
                          : FileText;
                    return <Icon className="size-8 shrink-0 text-[var(--bb-blue)]" />;
                  })()}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{up.file.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {fmtBytes(up.file.size)}
                      {up.info?.seconds != null && ` · ${fmtDuration(up.info.seconds)}`}
                      {up.state === "uploading" && ` · ${Math.floor(up.progress * 100)}%`}
                      {up.state === "done" && " · uploaded to Google Drive"}
                    </div>
                  </div>
                  {up.state === "done" && (
                    <CheckCircle2 className="size-5 text-emerald-600" aria-label="Uploaded" />
                  )}
                </div>
                <div
                  className="mt-2 h-2 rounded-full bg-muted"
                  role="progressbar"
                  aria-label="Upload progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.floor(up.progress * 100)}
                >
                  <div
                    className={cn(
                      "h-2 rounded-full transition-[width]",
                      up.state === "failed" ? "bg-[var(--bb-orange-deep)]" : "bg-[var(--bb-blue)]",
                    )}
                    style={{ width: `${Math.max(2, up.progress * 100)}%` }}
                  />
                </div>
                {up.state === "failed" && (
                  <p className="mt-2 text-xs text-[var(--bb-bad-ink)]">{up.error}</p>
                )}
                <div className="mt-2 flex gap-2">
                  {up.state === "uploading" && (
                    <Button size="sm" variant="ghost" onClick={cancel}>
                      <X className="size-4" /> Cancel upload
                    </Button>
                  )}
                  {up.state === "failed" && (
                    <Button size="sm" variant="outline" onClick={() => start(up.file)}>
                      Try again
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={() => input.current?.click()}>
                    Replace file
                  </Button>
                </div>
              </div>
            )}
            <input
              ref={input}
              type="file"
              accept={UPLOAD_ACCEPT}
              className="sr-only"
              aria-label="Choose a file"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) start(f);
              }}
            />
          </Field>
          <div>
            <button
              type="button"
              className="text-sm font-semibold"
              aria-expanded={showNotes}
              onClick={() => setShowNotes(!showNotes)}
            >
              {showNotes ? "▾" : "▸"}{" "}
              {revise ? "What you changed (optional)" : "Editor notes (optional)"}
            </button>
            {showNotes && (
              <Textarea
                aria-label="Editor notes"
                className="mt-2 text-sm"
                rows={3}
                maxLength={4000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Anything the scheduler should know: which cut, music, the caption idea, the event it's for…"
              />
            )}
          </div>
          <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center gap-2 border-t border-border bg-card/95 px-4 py-3 backdrop-blur">
            <Button disabled={!ready || busy} onClick={() => void submit()}>
              {busy
                ? "Sending…"
                : revise
                  ? `Send v${nextV} back to the queue`
                  : "Submit for Scheduling"}
            </Button>
            <Button variant="ghost" onClick={close}>
              Close
            </Button>
            {!ready && (
              <span className="text-xs text-muted-foreground">
                {!up
                  ? "Upload the file"
                  : uploading
                    ? "Waiting for the upload…"
                    : !title.trim()
                      ? "Add a title"
                      : !type
                        ? "Choose a content type"
                        : ""}
              </span>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

// ---------------- Thumbnail, version ----------------
/** The preview picture made when it was uploaded (or Drive's, or a film icon), with the video's length on it. */
export function Thumb({ c, size = 56 }: { c: MkContent; size?: number }) {
  const thumbs = useThumbs(true);
  const [broken, setBroken] = useState(false);
  const own = thumbs.data?.get(c.id);
  const src =
    own && own.version === c.video_version
      ? own.data
      : c.drive_thumbnail_link && !broken
        ? c.drive_thumbnail_link
        : null;
  return (
    <span
      className="relative grid shrink-0 place-items-center overflow-hidden rounded-md bg-[var(--bb-navy)] text-white"
      style={{ width: size, height: Math.round(size * 0.62) }}
    >
      {src ? (
        <img
          src={src}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
          className="absolute inset-0 size-full object-cover"
        />
      ) : (
        <Film className="size-5 opacity-70" />
      )}
      {src && <Play className="relative size-4 fill-white/90 text-white/90 drop-shadow" />}
      {c.video_seconds != null && (
        <span className="absolute bottom-0.5 right-0.5 rounded bg-black/75 px-1 text-[10px] font-semibold leading-4 text-white">
          {fmtDuration(c.video_seconds)}
        </span>
      )}
    </span>
  );
}
export const VersionBadge = ({ c }: { c: MkContent }) =>
  (c.video_version ?? 1) > 1 ? (
    <span className="inline-block rounded-full bg-emerald-100 px-2 py-px text-[11px] font-semibold text-emerald-900">
      Revised v{c.video_version}
    </span>
  ) : (
    <span className="inline-block rounded-full bg-sky-50 px-2 py-px text-[11px] font-semibold text-sky-900 ring-1 ring-sky-200">
      v1
    </span>
  );
const TagPill = ({ tag }: { tag: string | null }) => {
  const t = changeTagOf(tag);
  return t ? (
    <span className={cn("rounded-full px-2 py-px text-[11px] font-semibold", t.tone)}>
      {t.label}
    </span>
  ) : null;
};
/** The scheduler's feedback on a video that was sent back. */
function ChangeNotes({ c, d }: { c: MkContent; d?: MkData }) {
  const late = !!c.change_due && c.change_due < today();
  return (
    <div className="rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-950 ring-1 ring-red-200">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
        <span>
          Feedback from {(d && personName(d, c.change_by)) ?? "the scheduler"}
          {c.change_at ? ` · ${fmtTime(c.change_at)}` : ""}
        </span>
        {c.change_due && (
          <span className={cn(late && "rounded bg-red-600 px-1.5 text-white")}>
            {late ? "Overdue: " : "Due "}
            {fmtDate(c.change_due)}
          </span>
        )}
      </div>
      <p className="mt-1 whitespace-pre-wrap">{c.change_notes}</p>
    </div>
  );
}
const DriveLink = ({ c }: { c: MkContent }) =>
  c.drive_web_view_link ? (
    <a
      href={c.drive_web_view_link}
      target="_blank"
      rel="noreferrer"
      onClick={(e) => e.stopPropagation()}
      className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
    >
      Open in Drive <ExternalLink className="size-3" />
    </a>
  ) : null;

// ---------------- Video editors: the Upload screen ----------------
/** The content creators' first screen: one big place to drop finished content, with their lists kept small below. */
export function MySubmissions({
  d,
  onNew,
  onRevisions,
}: {
  d: MkData;
  /** Open the upload drawer (with the file already chosen, when one was dropped or picked here). */
  /** What was chosen or dropped: one file opens the usual upload, several (or a folder) the multi-file upload. */
  onNew: (picked?: Picked) => void;
  onRevisions: () => void;
}) {
  const sentBack = revisionsFor(d).length;
  const mine = d.content.filter((c) => c.uploaded_by && c.uploaded_by === d.me);
  const waiting = mine
    .filter((c) => c.status === "ready_to_schedule")
    .sort((a, b) => (b.uploaded_at ?? "").localeCompare(a.uploaded_at ?? ""));
  const done = mine
    .filter((c) => c.status === "scheduled" || c.status === "published")
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .slice(0, 20);
  const del = useDeleteQueued();
  const [showWaiting, setShowWaiting] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  return (
    <div className="mx-auto max-w-3xl">
      {sentBack > 0 && (
        <button
          type="button"
          onClick={onRevisions}
          className="mb-3 flex w-full items-center gap-2 rounded-xl bg-red-50 px-3 py-2.5 text-left text-sm font-semibold text-red-900 ring-1 ring-red-200 hover:bg-red-100"
        >
          <span className="rounded-full bg-red-600 px-2 py-px text-xs text-white">{sentBack}</span>
          {sentBack === 1 ? "1 piece was" : `${sentBack} pieces were`} sent back for changes. Open
          Revisions Needed →
        </button>
      )}
      <div
        data-upload-zone
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void fromDrop(e.dataTransfer).then((picked) =>
            picked.files.length
              ? onNew(picked)
              : toast.error(
                  "Nothing here to upload: choose videos, photos, graphics, PDFs, Word documents or ZIPs.",
                ),
          );
        }}
        className={cn(
          "flex flex-col items-center justify-center rounded-3xl border-2 border-dashed bg-card px-6 py-10 text-center shadow-[0_10px_30px_rgba(0,37,76,0.08)] transition sm:py-14",
          over ? "border-[var(--bb-blue)] bg-[var(--bb-blue)]/5" : "border-[var(--bb-blue)]/30",
        )}
      >
        <span className="grid size-16 place-items-center rounded-full bg-[var(--bb-blue)]/10 text-[var(--bb-blue)]">
          <Upload className="size-8" />
        </span>
        <h2 className="mt-4 text-2xl font-bold text-[var(--bb-navy)]">Upload your content</h2>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">
          Drag files or a whole folder here, or click Upload content. Then pick the type, and it
          goes to the scheduler.
        </p>
        <Button
          data-shortcut-new
          size="lg"
          className="mt-5 h-12 rounded-full px-8 text-base"
          onClick={() => input.current?.click()}
        >
          Upload content
        </Button>
        <button
          type="button"
          className="mt-3 text-sm font-semibold text-[var(--bb-blue)] hover:underline"
          onClick={() => folderInput.current?.click()}
        >
          or upload a whole folder
        </button>
        <p className="mt-2 text-xs text-muted-foreground">
          Large files and big folders are fine: they upload straight to Google Drive, 3 at a time.
        </p>
        <input
          ref={input}
          type="file"
          multiple
          accept={UPLOAD_ACCEPT}
          className="sr-only"
          aria-label="Choose content to upload"
          onChange={(e) => {
            const picked = tidy([...(e.target.files ?? [])]);
            e.target.value = "";
            if (picked.files.length) onNew(picked);
          }}
        />
        <input
          ref={folderInput}
          type="file"
          multiple
          className="sr-only"
          aria-label="Choose a folder to upload"
          {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
          onChange={(e) => {
            const picked = fromFolderInput(e.target.files);
            e.target.value = "";
            if (picked.files.length) onNew(picked);
            else
              toast.error(
                "That folder has nothing to upload (videos, photos, graphics, PDFs, Word or ZIP).",
              );
          }}
        />
      </div>

      {(waiting.length > 0 || done.length > 0) && (
        <div className="mt-5 divide-y divide-border rounded-2xl bg-card px-4 ring-1 ring-border">
          {waiting.length > 0 && (
            <div className="py-3">
              <button
                type="button"
                className="flex w-full items-center justify-between gap-2 text-left text-sm font-semibold"
                aria-expanded={showWaiting}
                onClick={() => setShowWaiting(!showWaiting)}
              >
                <span>
                  Waiting to be scheduled{" "}
                  <span className="ml-1 rounded-full bg-[var(--bb-aqua)]/20 px-2 py-px text-xs">
                    {waiting.length}
                  </span>
                </span>
                <span className="text-muted-foreground">{showWaiting ? "Hide ▾" : "Show ▸"}</span>
              </button>
              {showWaiting && (
                <ul className="mt-2 space-y-2">
                  {waiting.map((c) => (
                    <li key={c.id} className="flex min-w-0 flex-wrap items-center gap-3 py-1">
                      <Thumb c={c} />
                      <div className="min-w-0 flex-[1_1_12rem]">
                        <div className="truncate text-sm font-medium">{c.title}</div>
                        <div className="text-xs text-muted-foreground">
                          {c.content_type} · uploaded {c.uploaded_at ? fmtTime(c.uploaded_at) : ""}
                        </div>
                      </div>
                      <VersionBadge c={c} />
                      <DriveLink c={c} />
                      {canDeleteQueued(d, c) && (
                        <button
                          type="button"
                          aria-label={`Delete ${c.title}`}
                          title="Delete (before it's scheduled)"
                          onClick={() => void del(c)}
                          className="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {done.length > 0 && (
            <div className="py-3">
              <button
                type="button"
                className="flex w-full items-center justify-between gap-2 text-left text-sm font-semibold"
                aria-expanded={showDone}
                onClick={() => setShowDone(!showDone)}
              >
                <span>
                  Recently scheduled{" "}
                  <span className="ml-1 rounded-full bg-muted px-2 py-px text-xs">
                    {done.length}
                  </span>
                </span>
                <span className="text-muted-foreground">{showDone ? "Hide ▾" : "Show ▸"}</span>
              </button>
              {showDone && (
                <ul className="mt-2 divide-y divide-border">
                  {done.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                      <span className="min-w-0 flex-1 truncate">{c.title}</span>
                      <span className="text-xs text-muted-foreground">{whenText(c)}</span>
                      <MkStatusPill status={c.status} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------- Schedulers: queue + calendar ----------------
/** Delete a posting from the queue: asks first, takes it off the screen at once, and offers Undo (it moves to
 *  Archived, so a manager can also restore it later). Returns true when deleted. */
export function useDeleteQueued() {
  const run = useMkRun();
  return async (c: MkContent) => {
    if (
      !(await confirmAction({
        title: `Delete "${c.title}"?`,
        description:
          "It's taken off the queue and the calendar. You can undo it straight away, and a manager can restore it from Archived later. The file stays in Google Drive.",
        confirm: "Delete posting",
        destructive: true,
      }))
    )
      return false;
    const ok = await run(() => deleteQueued(c.id), undefined, {
      patch: patchContent(c.id, { status: "archived" }),
    });
    if (ok)
      toast.success(`Deleted: ${c.title.slice(0, 60)}`, {
        duration: 8000,
        action: {
          label: "Undo",
          onClick: () =>
            void run(() => deleteQueued(c.id, true), "Back in the queue", {
              patch: patchContent(c.id, { status: c.status }),
            }),
        },
      });
    return ok;
  };
}

export function ScheduleView({
  d,
  onOpen,
  onRequestChanges,
  onCreate,
}: {
  d: MkData;
  onOpen: (id: string, date?: string) => void;
  onRequestChanges: (id: string) => void;
  /** The "+" on a calendar day: plan a new piece on that date. */
  onCreate: (defaults: {
    publish_date?: string | null;
    campaign_id?: string | null;
    plan?: boolean;
  }) => void;
}) {
  const [type, setType] = useState("");
  const [editor, setEditor] = useState("");
  const del = useDeleteQueued();
  // Compact queue (remembered in this browser): one line per upload, so many more fit on screen.
  const [compact, setCompactState] = useState(() => {
    try {
      return typeof window !== "undefined" && localStorage.getItem("mk.queueCompact") === "1";
    } catch {
      return false;
    }
  });
  const setCompact = (on: boolean) => {
    setCompactState(on);
    try {
      localStorage.setItem("mk.queueCompact", on ? "1" : "0");
    } catch {
      /* private window: just for now */
    }
  };
  const queue = useMemo(
    () =>
      d.content
        .filter(
          (c) =>
            c.status === "ready_to_schedule" &&
            (!type || c.content_type === type) &&
            (!editor || c.uploaded_by === editor),
        )
        .sort((a, b) =>
          (b.uploaded_at ?? b.created_at).localeCompare(a.uploaded_at ?? a.created_at),
        ),
    [d.content, type, editor],
  );
  const all = d.content.filter((c) => c.status === "ready_to_schedule");
  const editors = [...new Set(all.map((c) => c.uploaded_by).filter(Boolean))] as string[];
  const types = [...new Set(all.map((c) => c.content_type).filter(Boolean))];
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
      <aside className="min-w-0 rounded-2xl bg-card p-3 shadow-[0_6px_18px_rgba(0,37,76,0.06)] xl:sticky xl:top-2 xl:max-h-[calc(100vh-1rem)] xl:overflow-y-auto">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          Ready to schedule
          <button
            type="button"
            aria-pressed={compact}
            onClick={() => setCompact(!compact)}
            className="order-last ml-auto rounded-full border border-border px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground hover:bg-accent"
            title={compact ? "Show full cards" : "Fit more on screen"}
          >
            {compact ? "Full cards" : "Compact"}
          </button>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-xs font-bold",
              all.length
                ? "bg-[var(--bb-orange-deep)] text-white"
                : "bg-muted text-muted-foreground",
            )}
          >
            {all.length}
          </span>
        </h2>
        <div className="mt-2 flex flex-wrap gap-2">
          <select
            aria-label="Content type"
            className={cn(compactFieldClass, "min-w-0 flex-1")}
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            <option value="">Any type</option>
            {types.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <select
            aria-label="Editor"
            className={cn(compactFieldClass, "min-w-0 flex-1")}
            value={editor}
            onChange={(e) => setEditor(e.target.value)}
          >
            <option value="">Any editor</option>
            {editors.map((p) => (
              <option key={p} value={p}>
                {personName(d, p)}
              </option>
            ))}
          </select>
        </div>
        <ul className="mt-3 space-y-2">
          {queue.map((c) => (
            <li
              key={c.id}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData("text/mk-queue", c.id);
                e.dataTransfer.effectAllowed = "move";
              }}
              className={cn(
                "cursor-grab rounded-xl border border-border bg-card hover:border-primary/50 active:cursor-grabbing",
                compact ? "p-1.5" : "p-2.5",
              )}
              data-queue-id={c.id}
            >
              {compact ? (
                // Compact: one line each (thumbnail, title and type, Schedule, send back).
                <div className="flex min-w-0 items-center gap-2">
                  <Thumb c={c} size={40} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium">{c.title}</div>
                    <div className="truncate text-[11px] text-muted-foreground">
                      {c.content_type}
                      {(c.video_version ?? 1) > 1 ? ` · Revised v${c.video_version}` : ""}
                      {" · "}
                      {personName(d, c.uploaded_by) ?? "Someone"}
                    </div>
                  </div>
                  <Button size="sm" className="h-7 px-2.5" onClick={() => onOpen(c.id)}>
                    Schedule
                  </Button>
                  <button
                    type="button"
                    aria-label={`Request changes to ${c.title}`}
                    title="Request Changes"
                    onClick={() => onRequestChanges(c.id)}
                    className="grid size-7 shrink-0 place-items-center rounded-full border border-red-200 text-red-700 hover:bg-red-50"
                  >
                    <RotateCcw className="size-3.5" />
                  </button>
                  {canDeleteQueued(d, c) && (
                    <button
                      type="button"
                      aria-label={`Delete ${c.title}`}
                      title="Delete"
                      onClick={() => void del(c)}
                      className="grid size-7 shrink-0 place-items-center rounded-full border border-border text-muted-foreground hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <div className="flex min-w-0 gap-2.5">
                    <Thumb c={c} size={64} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{c.title}</div>
                      <div className="mt-0.5 flex flex-wrap gap-1">
                        <span className="inline-block rounded-full bg-muted px-2 py-px text-[11px] font-semibold">
                          {c.content_type}
                        </span>
                        <VersionBadge c={c} />
                      </div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground">
                        {personName(d, c.uploaded_by) ?? "Someone"} ·{" "}
                        {c.uploaded_at ? fmtTime(c.uploaded_at) : ""}
                      </div>
                    </div>
                  </div>
                  {c.editor_notes && (
                    <p className="mt-1.5 line-clamp-2 text-[11px] text-muted-foreground">
                      “{c.editor_notes}”
                    </p>
                  )}
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <DriveLink c={c} />
                    {canDeleteQueued(d, c) && (
                      <button
                        type="button"
                        aria-label={`Delete ${c.title}`}
                        onClick={() => void del(c)}
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="size-3.5" /> Delete
                      </button>
                    )}
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-1.5">
                    <Button size="sm" className="h-8" onClick={() => onOpen(c.id)}>
                      Schedule
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800"
                      onClick={() => onRequestChanges(c.id)}
                    >
                      Request Changes
                    </Button>
                  </div>
                </>
              )}
            </li>
          ))}
          {!queue.length && (
            <li className="rounded-xl border border-dashed border-border p-3 text-sm text-muted-foreground">
              {all.length ? "Nothing matches these filters." : "All caught up: nothing waiting."}
            </li>
          )}
        </ul>
        {queue.length > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            Drag a card onto a day in the calendar, or click Schedule.
          </p>
        )}
      </aside>
      <div className="min-w-0">
        <MarketingCalendar
          d={d}
          onOpen={(id) => onOpen(id)}
          onCreate={onCreate}
          hideCreate
          onExternalDrop={(id, date) => onOpen(id, date)}
        />
      </div>
    </div>
  );
}

// ---------------- Schedulers: the schedule drawer ----------------
export function ScheduleDrawer({
  d,
  id,
  date,
  onClose,
  onRequestChanges,
}: {
  d: MkData;
  id: string;
  date?: string;
  onClose: () => void;
  onRequestChanges: () => void;
}) {
  const run = useMkRun();
  const del = useDeleteQueued();
  const c = d.content.find((x) => x.id === id);
  const [title, setTitle] = useState(c?.title ?? "");
  const [type, setType] = useState(c?.content_type ?? "");
  const [pub, setPub] = useState(date ?? c?.publish_date ?? "");
  const [time, setTime] = useState(c?.publish_time?.slice(0, 5) ?? "");
  const [tz, setTz] = useState(c?.publish_date ? c.time_zone : DEFAULT_TZ);
  const [plats, setPlats] = useState<string[]>(c ? (d.platformsOf.get(c.id) ?? []) : []);
  const [caption, setCaption] = useState(c?.caption ?? "");
  const [reviewer, setReviewer] = useState(c?.reviewer_id ?? "");
  const [more, setMore] = useState(false);
  const [hashtags, setHashtags] = useState(c?.hashtags ?? "");
  const [cta, setCta] = useState(c?.cta ?? "");
  const [campaign, setCampaign] = useState(c?.campaign_id ?? "");
  const [busy, setBusy] = useState(false);
  if (!c) return null;
  const can = canSchedule(d);
  const scheduled = c.status === "scheduled";
  const missing = !pub
    ? "Choose a publish date"
    : !plats.length
      ? "Choose at least one platform"
      : "";
  const save = async () => {
    if (missing) return toast.error(missing);
    setBusy(true);
    const ok = await run(
      async () => {
        await updateContent(c.id, {
          title: title.trim() || c.title,
          content_type: type,
          hashtags,
          cta,
          campaign_id: campaign || null,
          reviewer_id: reviewer || null,
        });
        await scheduleContent(c.id, pub, time || null, tz, plats, caption);
        // A new content type: move the file to that type's Drive subfolder.
        if (type !== c.content_type && c.drive_file_id) void fileIntoTypeFolder(c.id);
      },
      scheduled ? "Schedule updated" : `Scheduled for ${fmtDate(pub)}`,
    );
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="cc-brand w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader className="text-left">
          <div className="flex flex-wrap items-center gap-2">
            <MkStatusPill status={c.status} />
            <VersionBadge c={c} />
            <span className="text-xs text-muted-foreground">
              Uploaded by {personName(d, c.uploaded_by) ?? "someone"}
              {c.uploaded_at ? ` · ${fmtTime(c.uploaded_at)}` : ""}
            </span>
          </div>
          <SheetTitle className="text-xl">{c.title}</SheetTitle>
          <SheetDescription>
            {scheduled
              ? whenText(c)
              : "Set when and where it goes out. Scheduling it counts as its approval."}
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-5 px-4 pb-8">
          {c.drive_file_id && (
            <div>
              {c.drive_mime_type === "application/vnd.google-apps.folder" ? (
                // Several files submitted as one piece: Drive's grid of the folder's files.
                <div className="h-72 w-full overflow-hidden rounded-xl border border-border bg-white">
                  <iframe
                    title={`Files in ${c.title}`}
                    src={`https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(c.drive_file_id)}#grid`}
                    className="size-full"
                  />
                </div>
              ) : (
                <div className="aspect-video w-full overflow-hidden rounded-xl bg-black">
                  <iframe
                    title={`Preview of ${c.title}`}
                    src={drivePreview(c.drive_file_id)}
                    className="size-full"
                    allow="autoplay"
                  />
                </div>
              )}
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  {c.drive_file_name}
                  {c.drive_file_size ? ` · ${fmtBytes(c.drive_file_size)}` : ""}
                  {c.video_seconds != null ? ` · ${fmtDuration(c.video_seconds)}` : ""}
                </span>
                <DriveLink c={c} />
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">
                The preview shows when you're signed in to Google with access to the Marketing
                folder.
              </p>
            </div>
          )}
          {c.editor_notes && (
            <p className="rounded-lg bg-muted/60 px-3 py-2 text-sm">
              <b>Editor notes:</b> {c.editor_notes}
            </p>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Title" htmlFor="mk-s-title" className="sm:col-span-2">
              <input
                id="mk-s-title"
                className={fieldClass}
                value={title}
                disabled={!can}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={200}
              />
            </Field>
            <Field label="Content type" className="sm:col-span-2">
              <Pills
                label="Content type"
                options={[...new Set([...UPLOAD_TYPES, ...(type ? [type] : [])])]}
                value={type}
                onChange={setType}
                disabled={!can}
              />
            </Field>
            <Field label="Publish date" htmlFor="mk-s-date">
              <input
                id="mk-s-date"
                type="date"
                className={fieldClass}
                value={pub}
                disabled={!can}
                min={today()}
                onChange={(e) => setPub(e.target.value)}
              />
            </Field>
            <Field label="Publish time" htmlFor="mk-s-time">
              <div className="flex gap-2">
                <input
                  id="mk-s-time"
                  type="time"
                  className={fieldClass}
                  value={time}
                  disabled={!can}
                  onChange={(e) => setTime(e.target.value)}
                />
                <select
                  aria-label="Time zone"
                  className={cn(fieldClass, "w-32")}
                  value={tz}
                  disabled={!can}
                  onChange={(e) => setTz(e.target.value)}
                >
                  {TIME_ZONES.map((z) => (
                    <option key={z} value={z}>
                      {TZ_LABEL[z]}
                    </option>
                  ))}
                </select>
              </div>
            </Field>
            <Field label="Platforms" className="sm:col-span-2">
              <div className="flex flex-wrap gap-1.5">
                {d.platforms
                  .filter((p) => p.active || plats.includes(p.id))
                  .map((p) => {
                    const on = plats.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        aria-pressed={on}
                        disabled={!can}
                        onClick={() =>
                          setPlats((xs) => (on ? xs.filter((x) => x !== p.id) : [...xs, p.id]))
                        }
                        className={cn(
                          "h-8 rounded-full border px-3 text-sm",
                          on
                            ? "border-[var(--bb-blue)] bg-[var(--bb-blue)] text-white"
                            : "border-border bg-card hover:bg-accent",
                        )}
                      >
                        {p.label}
                      </button>
                    );
                  })}
              </div>
            </Field>
            <Field label="Caption / post copy" htmlFor="mk-s-caption" className="sm:col-span-2">
              <Textarea
                id="mk-s-caption"
                rows={4}
                className="text-sm"
                value={caption}
                disabled={!can}
                onChange={(e) => setCaption(e.target.value)}
              />
            </Field>
            <Field label="Reviewer (optional)" htmlFor="mk-s-reviewer">
              <select
                id="mk-s-reviewer"
                className={fieldClass}
                value={reviewer}
                disabled={!can}
                onChange={(e) => setReviewer(e.target.value)}
              >
                <option value="">None</option>
                {d.people
                  .filter((p) => p.active && d.members.some((m) => m.person_id === p.id))
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </Field>
          </div>
          <details
            open={more}
            onToggle={(e) => setMore((e.target as HTMLDetailsElement).open)}
            className="rounded-xl border border-border px-3 py-2"
          >
            <summary className="cursor-pointer select-none py-1 text-sm font-semibold">
              More details (optional)
            </summary>
            <div className="mt-3 grid grid-cols-1 gap-3 pb-2 sm:grid-cols-2">
              <Field label="Hashtags" htmlFor="mk-s-tags">
                <input
                  id="mk-s-tags"
                  className={fieldClass}
                  value={hashtags}
                  disabled={!can}
                  onChange={(e) => setHashtags(e.target.value)}
                />
              </Field>
              <Field label="Call to action" htmlFor="mk-s-cta">
                <input
                  id="mk-s-cta"
                  className={fieldClass}
                  value={cta}
                  disabled={!can}
                  onChange={(e) => setCta(e.target.value)}
                />
              </Field>
              <Field label="Campaign" htmlFor="mk-s-camp" className="sm:col-span-2">
                <select
                  id="mk-s-camp"
                  className={fieldClass}
                  value={campaign}
                  disabled={!can}
                  onChange={(e) => setCampaign(e.target.value)}
                >
                  <option value="">No campaign</option>
                  {d.campaigns
                    .filter((x) => x.status !== "archived")
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                </select>
              </Field>
            </div>
          </details>
          {can && (
            <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center gap-2 border-t border-border bg-card/95 px-4 py-3 backdrop-blur">
              <Button disabled={busy || !!missing} onClick={() => void save()}>
                {busy ? "Saving…" : scheduled ? "Save schedule" : "Schedule Content"}
              </Button>
              {scheduled && (
                <Button
                  variant="outline"
                  onClick={async () => {
                    if (
                      !(await confirmAction({
                        title: "Move it back to Ready to schedule?",
                        description:
                          "Its publish date and time are cleared. The caption and platforms are kept.",
                        confirm: "Move back",
                      }))
                    )
                      return;
                    void run(() => unschedule(c.id), "Back in Ready to schedule").then(
                      (ok) => ok && onClose(),
                    );
                  }}
                >
                  Move back to Ready to schedule
                </Button>
              )}
              {(c.status === "ready_to_schedule" || scheduled) && (
                <Button
                  variant="outline"
                  className="border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800"
                  onClick={onRequestChanges}
                >
                  Request Changes
                </Button>
              )}
              {canDeleteQueued(d, c) && (
                <Button
                  variant="ghost"
                  className="text-muted-foreground hover:bg-red-50 hover:text-red-700"
                  onClick={() => void del(c).then((ok) => ok && onClose())}
                >
                  <Trash2 className="size-4" /> Delete
                </Button>
              )}
              <Button variant="ghost" onClick={onClose}>
                Close
              </Button>
              {missing && <span className="text-xs text-muted-foreground">{missing}</span>}
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

// ---------------- Schedulers: Request Changes (send it back to an editor) ----------------
/** Two working days from today (skipping the weekend): the default revision due date. */
function inWorkingDays(n: number) {
  const d = new Date(`${today()}T12:00:00`);
  while (n > 0) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) n--;
  }
  return d.toISOString().slice(0, 10);
}

export function RequestChangesDrawer({
  d,
  id,
  onClose,
  onBack,
}: {
  d: MkData;
  id: string;
  onClose: () => void;
  /** Back to the schedule drawer (when it was opened from there). */
  onBack?: () => void;
}) {
  const run = useMkRun();
  const c = d.content.find((x) => x.id === id);
  const editors = videoEditors(d);
  const [notes, setNotes] = useState("");
  const [to, setTo] = useState(c?.uploaded_by ?? "");
  const [due, setDue] = useState(inWorkingDays(2));
  const [tag, setTag] = useState<ChangeTag>("minor");
  const [busy, setBusy] = useState(false);
  if (!c) return null;
  // Whoever uploaded it is always offered (even if their access changed since).
  const options = editors.some((p) => p.id === c.uploaded_by)
    ? editors
    : [...d.people.filter((p) => p.id === c.uploaded_by), ...editors];
  const send = async () => {
    if (!notes.trim()) return toast.error("Say what needs to change.");
    setBusy(true);
    const ok = await run(
      () => requestChanges(c.id, notes.trim(), to || null, due || null, tag),
      `Sent back to ${personName(d, to || c.uploaded_by) ?? "the editor"}`,
    );
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="cc-brand w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader className="text-left">
          <span className="w-fit rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-800">
            Send back to editor
          </span>
          <SheetTitle className="text-xl">Request Changes</SheetTitle>
          <SheetDescription>
            {c.title} (v{c.video_version ?? 1})
            {c.status === "scheduled"
              ? ". It comes off the calendar until the new version is in."
              : ""}
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-5 px-4 pb-8">
          <Field label="Feedback / change notes" htmlFor="mk-rc-notes">
            <Textarea
              id="mk-rc-notes"
              rows={5}
              maxLength={4000}
              className="text-sm"
              value={notes}
              autoFocus
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. 0:14: fix the subtitle typo and boost the intro music"
            />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Send back to" htmlFor="mk-rc-to">
              <select
                id="mk-rc-to"
                className={fieldClass}
                value={to}
                onChange={(e) => setTo(e.target.value)}
              >
                {options.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.id === c.uploaded_by ? " (uploaded it)" : ""}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Revision due date" htmlFor="mk-rc-due">
              <input
                id="mk-rc-due"
                type="date"
                className={fieldClass}
                value={due}
                min={today()}
                onChange={(e) => setDue(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Priority tag">
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Priority tag">
              {CHANGE_TAGS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={tag === t.id}
                  onClick={() => setTag(t.id)}
                  className={cn(
                    "h-8 rounded-full border px-3 text-sm transition",
                    tag === t.id
                      ? cn(t.solid, "border-transparent font-semibold shadow-sm")
                      : "border-border bg-card hover:bg-accent",
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </Field>
          <p className="text-xs text-muted-foreground">
            They get a notification and a "Revise content" task due on that date. When they upload
            the new version it comes straight back to your queue.
          </p>
          <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center gap-2 border-t border-border bg-card/95 px-4 py-3 backdrop-blur">
            {onBack && (
              <Button variant="ghost" onClick={onBack}>
                <ArrowLeft className="size-4" /> Back to schedule
              </Button>
            )}
            <Button
              className="ml-auto bg-red-600 text-white hover:bg-red-700"
              disabled={busy || !notes.trim()}
              onClick={() => void send()}
            >
              {busy ? "Sending…" : "Send Back to Editor"}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

// ---------------- Revisions Needed ----------------
export function RevisionsView({
  d,
  onUpload,
  onNew,
}: {
  d: MkData;
  /** Open the upload drawer for the next version. */
  onUpload: (id: string) => void;
  onNew: () => void;
}) {
  const items = revisionsFor(d);
  const editorView = d.level === "editor";
  return (
    <Section
      title="Revisions Needed"
      count={items.length}
      accent="bad"
      action={
        canSubmitVideo(d) ? (
          <Button size="sm" variant="outline" onClick={onNew}>
            + Upload brand new content
          </Button>
        ) : undefined
      }
      description={
        editorView
          ? "Content the scheduler sent back for changes. Upload the revised file and it goes straight back to the queue."
          : "Content sent back to the creators, waiting for their revised version."
      }
    >
      {items.length ? (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {items.map((c) => {
            const can = canRevise(d, c);
            return (
              <li
                key={c.id}
                data-revision-id={c.id}
                className="flex min-w-0 flex-col rounded-2xl bg-card p-3.5 ring-1 ring-red-200"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <MkStatusPill status={c.status} />
                  <TagPill tag={c.change_tag} />
                </div>
                <div className="mt-2 flex min-w-0 gap-3">
                  <Thumb c={c} size={72} />
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold leading-snug">{c.title}</div>
                    <div className="text-xs text-muted-foreground">
                      {c.content_type} · Sent to{" "}
                      <b>{personName(d, c.assignee_id) ?? "the editor"}</b> · v
                      {c.video_version ?? 1}
                    </div>
                  </div>
                </div>
                <div className="mt-2.5">
                  <ChangeNotes c={c} d={d} />
                </div>
                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3">
                  <span className="min-w-0 truncate text-xs text-muted-foreground">
                    {c.drive_file_name}
                  </span>
                  <div className="flex items-center gap-2">
                    <DriveLink c={c} />
                    {can && (
                      <Button size="sm" onClick={() => onUpload(c.id)}>
                        Upload v{(c.video_version ?? 1) + 1} →
                      </Button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty>
          {editorView
            ? "Nothing to fix. Anything the scheduler sends back shows here."
            : "Nothing is waiting on changes."}
        </Empty>
      )}
    </Section>
  );
}

export const queueCount = (d: MkData) =>
  d.content.filter((c) => c.status === "ready_to_schedule").length;
/** The "Revisions Needed" count for this person's tab. */
export const revisionsCount = (d: MkData) => revisionsFor(d).length;
