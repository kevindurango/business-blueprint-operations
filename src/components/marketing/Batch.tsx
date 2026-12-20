// Uploading several files, or a whole folder, at once. The creator chooses:
//  · One piece of content: the files go into a new folder of their own in the Marketing Drive folder, and the
//    scheduler gets one item that opens that folder (e.g. the photos of a carousel).
//  · Separate pieces: each file is uploaded and submitted as its own item, with its own title (e.g. a batch of reels).
// Three files upload at a time, each resumable, with progress, retry and remove per file.
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  CheckCircle2,
  FileArchive,
  FileImage,
  FileText,
  FileVideo,
  FolderOpen,
  RotateCw,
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
import { plural } from "@/lib/cc/dates";
import { fieldClass } from "@/components/cc/bits";
import { confirmAction } from "@/components/ConfirmHost";
import { friendlyError } from "@/lib/friendly-error";
import { setThumb, submitUpload, UPLOAD_TYPES, type DriveMeta } from "@/lib/marketing/data";
import {
  createDriveFolderFn,
  discardDriveFileFn,
  notifySchedulersFn,
} from "@/lib/marketing/drive.functions";
import {
  fmtBytes,
  uploadToDrive,
  videoInfo,
  type DriveFile,
  type UploadFolder,
} from "@/lib/marketing/drive-upload";
import { useMkRun } from "./ContentPanel";
import { Field } from "./parts";
import { fileIntoTypeFolder, Pills } from "./Intake";

type Mode = "one" | "separate";
type Item = {
  key: string;
  file: File;
  title: string;
  /** Separate pieces only: its own type ("" = the shared type). */
  type: string;
  state: "waiting" | "uploading" | "done" | "failed";
  progress: number;
  drive?: DriveFile;
  error?: string;
  info?: { seconds: number | null; thumb: string | null };
};

const PARALLEL = 3;
const niceTitle = (name: string) =>
  name
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .trim()
    .slice(0, 200);

function FileIcon({ file }: { file: File }) {
  const Icon = file.type.startsWith("image/")
    ? FileImage
    : file.type.startsWith("video/")
      ? FileVideo
      : /zip/i.test(file.type) || /\.zip$/i.test(file.name)
        ? FileArchive
        : FileText;
  return <Icon className="size-5 shrink-0 text-[var(--bb-blue)]" />;
}

export function BatchDrawer({
  files,
  folderName,
  skipped,
  onClose,
}: {
  files: File[];
  folderName: string | null;
  skipped: number;
  onClose: () => void;
}) {
  const run = useMkRun();
  const allImages = files.every((f) => f.type.startsWith("image/"));
  // A folder, or all photos/graphics (a carousel), usually belongs together; a mix of videos is usually separate.
  const [mode, setMode] = useState<Mode>(folderName || allImages ? "one" : "separate");
  const [title, setTitle] = useState(folderName ?? "");
  const [type, setType] = useState(allImages ? (files.length > 1 ? "Carousel" : "Photos") : "");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<Item[]>(() =>
    files.map((file, i) => ({
      key: `${i}-${file.name}-${file.size}`,
      file,
      title: niceTitle(file.name),
      type: "",
      state: "waiting",
      progress: 0,
    })),
  );
  const [started, setStarted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitting, setSubmitting] = useState<{ at: number; of: number } | null>(null);
  const folder = useRef<UploadFolder | null>(null);
  const aborts = useRef(new Map<string, AbortController>());
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const closed = useRef(false);

  const patch = (key: string, p: Partial<Item>) =>
    setItems((list) => list.map((it) => (it.key === key ? { ...it, ...p } : it)));

  const uploading = items.some(
    (i) => i.state === "uploading" || (started && i.state === "waiting"),
  );
  const total = items.reduce((n, i) => n + i.file.size, 0);
  const sent = items.reduce((n, i) => n + i.file.size * (i.state === "done" ? 1 : i.progress), 0);
  const doneCount = items.filter((i) => i.state === "done").length;
  const failed = items.filter((i) => i.state === "failed");
  const allDone = items.length > 0 && doneCount === items.length;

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

  /** Uploads one file; then picks the next waiting one (so at most PARALLEL run at once). */
  const uploadOne = async (it: Item) => {
    if (closed.current) return;
    const ctl = new AbortController();
    aborts.current.set(it.key, ctl);
    patch(it.key, { state: "uploading", progress: 0, error: undefined });
    try {
      const drive = await uploadToDrive(it.file, {
        signal: ctl.signal,
        parent: mode === "one" ? (folder.current ?? undefined) : undefined,
        onProgress: (p) => patch(it.key, { progress: p }),
      });
      patch(it.key, { state: "done", progress: 1, drive });
      // Length and preview picture, read in the browser (separate pieces need one each; one piece uses the first).
      if (mode === "separate" || it.key === itemsRef.current[0]?.key)
        void videoInfo(it.file).then((info) => patch(it.key, { info }));
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      patch(it.key, { state: "failed", error: friendlyError(e, "The upload failed.") });
    } finally {
      aborts.current.delete(it.key);
    }
    pump();
  };
  const pump = () => {
    if (closed.current) return;
    const list = itemsRef.current;
    const running = list.filter((i) => i.state === "uploading").length;
    const next = list
      .filter((i) => i.state === "waiting")
      .slice(0, Math.max(0, PARALLEL - running));
    for (const it of next) {
      it.state = "uploading"; // claim it now, so the next pump doesn't start it twice
      void uploadOne(it);
    }
  };

  const start = async () => {
    if (mode === "one" && !title.trim())
      return toast.error("Give it a title first: it names the Drive folder.");
    setBusy(true);
    try {
      if (mode === "one" && !folder.current)
        folder.current = await createDriveFolderFn({ data: { name: title.trim() } });
      setStarted(true);
      setTimeout(pump, 0);
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't start the upload. Try again."));
    } finally {
      setBusy(false);
    }
  };
  const retry = (it: Item) => {
    patch(it.key, { state: "waiting", progress: 0, error: undefined });
    setTimeout(pump, 0);
  };
  const discardFile = (it: Item) => {
    if (!it.drive) return;
    void discardDriveFileFn({
      data: {
        fileId: it.drive.driveFileId,
        parent:
          mode === "one" && folder.current
            ? { id: folder.current.id, token: folder.current.token }
            : undefined,
      },
    }).catch(() => {});
  };
  const remove = (it: Item) => {
    aborts.current.get(it.key)?.abort();
    discardFile(it);
    setItems((list) => list.filter((x) => x.key !== it.key));
    setTimeout(pump, 0);
  };
  /** Stops everything and bins what was uploaded (the whole new folder, or each separate file). */
  const abandon = () => {
    closed.current = true;
    for (const c of aborts.current.values()) c.abort();
    if (mode === "one" && folder.current)
      void discardDriveFileFn({ data: { fileId: folder.current.id } }).catch(() => {});
    else for (const it of itemsRef.current) discardFile(it);
  };
  const close = async () => {
    if (
      started &&
      !(await confirmAction({
        title: uploading ? "Stop uploading and close?" : "Close without submitting?",
        description: "What's uploaded so far is moved to the Drive bin.",
        confirm: "Close",
        cancel: "Keep going",
        destructive: true,
      }))
    )
      return;
    if (started) abandon();
    onClose();
  };

  const missing = useMemo(() => {
    if (!items.length) return "Add some files";
    if (mode === "one") {
      if (!title.trim()) return "Add a title";
      if (!type) return "Choose a content type";
    } else {
      if (items.some((i) => !i.title.trim())) return "Every piece needs a title";
      if (items.some((i) => !(i.type || type))) return "Choose a content type";
    }
    if (!started) return "";
    if (failed.length) return `${plural(failed.length, "file")} didn't upload: retry or remove`;
    if (!allDone) return "Waiting for the uploads…";
    return "";
  }, [items, mode, title, type, started, failed.length, allDone]);

  const submit = async () => {
    if (missing || !allDone) return;
    setBusy(true);
    const origin = window.location.origin;
    if (mode === "one") {
      const f = folder.current!;
      const first = items[0];
      const drive: DriveMeta = {
        driveFileId: f.id,
        driveWebViewLink: f.webViewLink,
        thumbnailLink: null,
        fileName: `${title.trim().slice(0, 200)} (${plural(items.length, "file")})`,
        mimeType: "application/vnd.google-apps.folder",
        fileSize: total,
        durationSeconds: null,
      };
      let id = "";
      const ok = await run(
        async () => {
          id = await submitUpload(title.trim(), type, notes, drive);
        },
        `Sent for scheduling: ${plural(items.length, "file")} in one folder`,
      );
      setBusy(false);
      if (!ok) return;
      if (first?.info?.thumb) void setThumb(id, first.info.thumb).catch(() => {});
      void fileIntoTypeFolder(id);
      void notifySchedulersFn({ data: { id, origin } }).catch(() => {});
      closed.current = true;
      onClose();
      return;
    }
    // Separate pieces: one item each.
    let n = 0;
    const left: Item[] = [];
    for (const it of items) {
      setSubmitting({ at: n + 1, of: items.length });
      try {
        const id = await submitUpload(it.title.trim(), it.type || type, notes, {
          ...it.drive!,
          durationSeconds: it.info?.seconds ?? null,
        });
        n++;
        if (it.info?.thumb) void setThumb(id, it.info.thumb).catch(() => {});
        void fileIntoTypeFolder(id, true);
        void notifySchedulersFn({ data: { id, origin } }).catch(() => {});
      } catch (e) {
        left.push({ ...it, error: friendlyError(e, "Couldn't submit this one.") });
      }
    }
    setSubmitting(null);
    setBusy(false);
    await run(async () => {}, n ? `Sent for scheduling: ${plural(n, "piece")}` : undefined);
    if (left.length) {
      setItems(left);
      toast.error(
        `${plural(left.length, "piece")} couldn't be submitted. Check them and try again.`,
      );
      return;
    }
    closed.current = true;
    onClose();
  };

  return (
    <Sheet open onOpenChange={(o) => !o && void close()}>
      <SheetContent
        className="cc-brand w-full overflow-y-auto sm:max-w-2xl"
        onInteractOutside={(e) => uploading && e.preventDefault()}
      >
        <SheetHeader className="text-left">
          <SheetTitle className="text-xl">
            Upload {plural(items.length, "file")}
            {folderName ? ` from “${folderName}”` : ""}
          </SheetTitle>
          <SheetDescription>
            {fmtBytes(total)} in total
            {skipped > 0 &&
              ` · ${plural(skipped, "file")} left out (hidden, empty, unsupported or over the limit)`}
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-5 px-4 pb-8">
          <Field label="Submit as">
            <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Submit as">
              {(
                [
                  [
                    "one",
                    "One piece of content",
                    "All the files in one Drive folder, as one item for the scheduler (e.g. a carousel).",
                  ],
                  [
                    "separate",
                    "Separate pieces",
                    "Each file is its own item for the scheduler, with its own title (e.g. a batch of reels).",
                  ],
                ] as const
              ).map(([v, label, why]) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={mode === v}
                  disabled={started}
                  onClick={() => setMode(v)}
                  className={cn(
                    "rounded-xl border p-3 text-left transition disabled:cursor-not-allowed",
                    mode === v
                      ? "border-[var(--bb-blue)] bg-[var(--bb-blue)]/5 ring-1 ring-[var(--bb-blue)]"
                      : "border-border hover:bg-accent disabled:opacity-50",
                  )}
                >
                  <span className="block text-sm font-semibold">{label}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{why}</span>
                </button>
              ))}
            </div>
            {started && (
              <p className="mt-1.5 text-xs text-muted-foreground">
                Fixed once the upload starts (it decides where the files go in Drive).
              </p>
            )}
          </Field>

          {mode === "one" && (
            <Field label="Title" htmlFor="mk-batch-title">
              <input
                id="mk-batch-title"
                className={fieldClass}
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Feb Conference carousel"
              />
            </Field>
          )}
          <Field
            label={mode === "one" ? "Content type" : "Content type (for all, unless changed below)"}
          >
            <Pills label="Content type" options={UPLOAD_TYPES} value={type} onChange={setType} />
          </Field>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
              <span className="font-semibold">Files</span>
              {started && (
                <span className="text-xs text-muted-foreground">
                  {doneCount} of {items.length} uploaded · {fmtBytes(sent)} of {fmtBytes(total)}
                </span>
              )}
            </div>
            {started && (
              <div
                className="mb-2 h-2 rounded-full bg-muted"
                role="progressbar"
                aria-label="Total upload progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.floor((sent / (total || 1)) * 100)}
              >
                <div
                  className="h-2 rounded-full bg-[var(--bb-blue)] transition-[width]"
                  style={{ width: `${Math.max(2, (sent / (total || 1)) * 100)}%` }}
                />
              </div>
            )}
            <ul className="max-h-[45vh] divide-y divide-border overflow-y-auto rounded-xl border border-border">
              {items.map((it) => (
                <li key={it.key} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <FileIcon file={it.file} />
                  <div className="min-w-0 flex-[1_1_12rem]">
                    {mode === "separate" ? (
                      <input
                        aria-label={`Title for ${it.file.name}`}
                        className={cn(fieldClass, "h-8 text-sm")}
                        maxLength={200}
                        value={it.title}
                        onChange={(e) => patch(it.key, { title: e.target.value })}
                      />
                    ) : (
                      <div className="truncate text-sm font-medium" title={it.file.name}>
                        {it.file.name}
                      </div>
                    )}
                    <div className="text-xs text-muted-foreground">
                      {mode === "separate" && <span className="mr-1">{it.file.name} ·</span>}
                      {fmtBytes(it.file.size)}
                      {it.state === "uploading" && ` · ${Math.floor(it.progress * 100)}%`}
                      {it.state === "waiting" && started && " · waiting"}
                    </div>
                    {it.state === "uploading" && (
                      <div className="mt-1 h-1 rounded-full bg-muted">
                        <div
                          className="h-1 rounded-full bg-[var(--bb-blue)]"
                          style={{ width: `${Math.max(2, it.progress * 100)}%` }}
                        />
                      </div>
                    )}
                    {it.error && (
                      <p className="mt-0.5 text-xs text-[var(--bb-bad-ink)]">{it.error}</p>
                    )}
                  </div>
                  {mode === "separate" && (
                    <select
                      aria-label={`Content type for ${it.file.name}`}
                      className={cn(fieldClass, "h-8 w-44 text-sm")}
                      value={it.type}
                      onChange={(e) => patch(it.key, { type: e.target.value })}
                    >
                      <option value="">{type ? `Same (${type})` : "Type…"}</option>
                      {UPLOAD_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  )}
                  {it.state === "done" && (
                    <CheckCircle2 className="size-5 text-emerald-600" aria-label="Uploaded" />
                  )}
                  {it.state === "failed" && (
                    <Button size="sm" variant="outline" className="h-8" onClick={() => retry(it)}>
                      <RotateCw className="size-3.5" /> Retry
                    </Button>
                  )}
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-8"
                    aria-label={`Remove ${it.file.name}`}
                    disabled={busy}
                    onClick={() => remove(it)}
                  >
                    <X className="size-4" />
                  </Button>
                </li>
              ))}
            </ul>
          </div>

          <Field label="Notes for the scheduler (optional)" htmlFor="mk-batch-notes">
            <Textarea
              id="mk-batch-notes"
              rows={2}
              maxLength={4000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={
                mode === "one" ? "e.g. Use photos 1–6 in this order" : "Applies to every piece"
              }
              className="text-sm"
            />
          </Field>

          <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center gap-2 border-t border-border bg-card/95 px-4 py-3 backdrop-blur">
            {!started ? (
              <Button disabled={busy || !items.length} onClick={() => void start()}>
                {mode === "one" ? <FolderOpen className="size-4" /> : null}
                {busy ? "Starting…" : `Start uploading ${plural(items.length, "file")}`}
              </Button>
            ) : (
              <Button disabled={!!missing || busy} onClick={() => void submit()}>
                {submitting
                  ? `Submitting ${submitting.at} of ${submitting.of}…`
                  : busy
                    ? "Sending…"
                    : mode === "one"
                      ? "Submit for Scheduling"
                      : `Submit ${plural(items.length, "piece")} for Scheduling`}
              </Button>
            )}
            <Button variant="ghost" onClick={() => void close()}>
              Close
            </Button>
            {missing && started && <span className="text-xs text-muted-foreground">{missing}</span>}
            {!started && (
              <span className="text-xs text-muted-foreground">
                You can fill in titles and types while it uploads.
              </span>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
