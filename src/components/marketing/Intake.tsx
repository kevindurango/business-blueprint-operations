// Video intake (two roles):
//   Video editors: "+ New content" opens the submission drawer (title, content type, upload to Google Drive, notes),
//   and "My submissions" lists what's still waiting to be scheduled; once scheduled it drops off.
//   Schedulers: the Schedule view pairs the "Ready to schedule" queue with the calendar. Drag a card onto a day, or
//   open it, then set the publish date, time, platforms and caption and schedule it (that counts as its approval).
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { toast } from "sonner";
import { Bell, CheckCircle2, ExternalLink, FileVideo, Film, Upload, X } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { fmtDate, fmtTime, plural, today } from "@/lib/cc/dates";
import { compactFieldClass, Empty, fieldClass, Section } from "@/components/cc/bits";
import {
  canSchedule,
  drivePreview,
  markRead,
  scheduleContent,
  submitUpload,
  TIME_ZONES,
  TZ_LABEL,
  unschedule,
  updateContent,
  useMarketingLive,
  useNotifications,
  VIDEO_TYPES,
  type MkContent,
  type MkData,
  type MkNotification,
} from "@/lib/marketing/data";
import { discardDriveFileFn, notifySchedulersFn } from "@/lib/marketing/drive.functions";
import { fmtBytes, uploadToDrive, type DriveFile } from "@/lib/marketing/drive-upload";
import { MarketingCalendar } from "./Calendar";
import { useMkRun } from "./ContentPanel";
import { Field, MkStatusPill, personName, whenText } from "./parts";

const DEFAULT_TZ = "Australia/Sydney";

function Pills({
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
};

export function SubmitDrawer({ onClose }: { onClose: () => void }) {
  const run = useMkRun();
  const [title, setTitle] = useState("");
  const [type, setType] = useState("");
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
    if (!/^(video|image)\//.test(file.type))
      return void toast.error("Choose a video (or image) file.");
    const ctl = new AbortController();
    abort.current = ctl;
    const next: Up = { file, progress: 0, state: "uploading" };
    setUp(next);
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
        setUp((u) => (u && u.file === file ? { ...u, state: "failed", error: e.message } : u));
      });
  };
  const cancel = () => {
    abort.current?.abort();
    discard(up);
    setUp(null);
  };
  const close = () => {
    if (uploading && !window.confirm("The video is still uploading. Close and cancel the upload?"))
      return;
    if (
      !uploading &&
      up?.drive &&
      !window.confirm("The video is uploaded but not submitted. Close and discard it?")
    )
      return;
    cancel();
    onClose();
  };
  const ready = title.trim() && type && up?.state === "done" && up.drive;
  const submit = async () => {
    if (!ready) return;
    setBusy(true);
    let id = "";
    const ok = await run(async () => {
      id = await submitUpload(title.trim(), type, notes, up!.drive!);
    }, "Sent for scheduling");
    setBusy(false);
    if (!ok) return;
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
          <SheetTitle className="text-xl">New content</SheetTitle>
          <SheetDescription>
            Upload the finished video. The scheduler sets the date, platforms and caption.
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-5 px-4 pb-8">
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
          <Field label="Content type">
            <Pills label="Content type" options={VIDEO_TYPES} value={type} onChange={setType} />
          </Field>
          <Field label="Upload to Google Drive">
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
                <p className="text-sm">Drag the video here</p>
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
                  <FileVideo className="size-8 shrink-0 text-[var(--bb-blue)]" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{up.file.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {fmtBytes(up.file.size)}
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
              accept="video/*,image/*"
              className="sr-only"
              aria-label="Choose a video"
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
              {showNotes ? "▾" : "▸"} Editor notes (optional)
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
              {busy ? "Sending…" : "Submit for Scheduling"}
            </Button>
            <Button variant="ghost" onClick={close}>
              Close
            </Button>
            {!ready && (
              <span className="text-xs text-muted-foreground">
                {!up
                  ? "Upload the video"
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

// ---------------- Thumbnail ----------------
function Thumb({ c, size = 56 }: { c: MkContent; size?: number }) {
  const [broken, setBroken] = useState(false);
  return c.drive_thumbnail_link && !broken ? (
    <img
      src={c.drive_thumbnail_link}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
      className="shrink-0 rounded-md object-cover"
      style={{ width: size, height: size * 0.62 }}
    />
  ) : (
    <span
      className="grid shrink-0 place-items-center rounded-md bg-[var(--bb-navy)]/8 text-[var(--bb-navy)]"
      style={{ width: size, height: size * 0.62 }}
    >
      <Film className="size-5" />
    </span>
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

// ---------------- Video editors: My submissions ----------------
export function MySubmissions({ d, onNew }: { d: MkData; onNew: () => void }) {
  const mine = d.content.filter((c) => c.uploaded_by && c.uploaded_by === d.me);
  const waiting = mine
    .filter((c) => c.status === "ready_to_schedule")
    .sort((a, b) => (b.uploaded_at ?? "").localeCompare(a.uploaded_at ?? ""));
  const done = mine
    .filter((c) => c.status === "scheduled" || c.status === "published")
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    .slice(0, 20);
  const [showDone, setShowDone] = useState(false);
  return (
    <div>
      <Section
        title="Waiting to be scheduled"
        count={waiting.length}
        accent="aqua"
        action={
          <Button size="sm" onClick={onNew}>
            + New content
          </Button>
        }
        description="Once the scheduler schedules a video it leaves this list."
      >
        {waiting.length ? (
          <ul className="space-y-2">
            {waiting.map((c) => (
              <li
                key={c.id}
                className="flex min-w-0 flex-wrap items-center gap-3 rounded-xl bg-card p-3 ring-1 ring-border"
              >
                <Thumb c={c} />
                <div className="min-w-0 flex-[1_1_12rem]">
                  <div className="truncate font-medium">{c.title}</div>
                  <div className="text-xs text-muted-foreground">
                    {c.content_type} · uploaded {c.uploaded_at ? fmtTime(c.uploaded_at) : ""}
                  </div>
                </div>
                <DriveLink c={c} />
                <MkStatusPill status={c.status} />
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Nothing waiting. Use + New content to upload a finished video.</Empty>
        )}
      </Section>
      {done.length > 0 && (
        <Section title="Recently scheduled" count={done.length}>
          <button
            type="button"
            className="text-sm font-semibold"
            aria-expanded={showDone}
            onClick={() => setShowDone(!showDone)}
          >
            {showDone ? "▾ Hide" : "▸ Show"}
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
        </Section>
      )}
    </div>
  );
}

// ---------------- Schedulers: queue + calendar ----------------
export function ScheduleView({
  d,
  onOpen,
}: {
  d: MkData;
  onOpen: (id: string, date?: string) => void;
}) {
  const [type, setType] = useState("");
  const [editor, setEditor] = useState("");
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
              className="cursor-grab rounded-xl border border-border bg-card p-2.5 hover:border-primary/50 active:cursor-grabbing"
              data-queue-id={c.id}
            >
              <div className="flex min-w-0 gap-2.5">
                <Thumb c={c} size={64} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{c.title}</div>
                  <span className="mt-0.5 inline-block rounded-full bg-muted px-2 py-px text-[11px] font-semibold">
                    {c.content_type}
                  </span>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">
                    {personName(d, c.uploaded_by) ?? "Someone"} ·{" "}
                    {c.uploaded_at ? fmtTime(c.uploaded_at) : ""}
                  </div>
                </div>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <DriveLink c={c} />
                <Button size="sm" className="h-7" onClick={() => onOpen(c.id)}>
                  Schedule
                </Button>
              </div>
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
          onCreate={() => {}}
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
}: {
  d: MkData;
  id: string;
  date?: string;
  onClose: () => void;
}) {
  const run = useMkRun();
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
              <div className="aspect-video w-full overflow-hidden rounded-xl bg-black">
                <iframe
                  title={`Preview of ${c.title}`}
                  src={drivePreview(c.drive_file_id)}
                  className="size-full"
                  allow="autoplay"
                />
              </div>
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  {c.drive_file_name}
                  {c.drive_file_size ? ` · ${fmtBytes(c.drive_file_size)}` : ""}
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
                options={[...new Set([...VIDEO_TYPES, ...(type ? [type] : [])])]}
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
                  onClick={() =>
                    void run(() => unschedule(c.id), "Back in Ready to schedule").then(
                      (ok) => ok && onClose(),
                    )
                  }
                >
                  Move back to Ready to schedule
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

// ---------------- Notification bell (Command Centre header) ----------------
export function NotificationBell({
  enabled,
  onOpen,
}: {
  enabled: boolean;
  onOpen: (n: MkNotification) => void;
}) {
  useMarketingLive(enabled);
  const q = useNotifications(enabled);
  if (!enabled) return null;
  const items = q.data ?? [];
  const unread = items.filter((n) => !n.read_at);
  return (
    <DropdownMenu
      onOpenChange={(o) => {
        if (!o && unread.length) void markRead(unread.map((n) => n.id)).then(() => q.refetch());
      }}
    >
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Notifications${unread.length ? ` (${unread.length} new)` : ""}`}
          className="relative inline-flex size-8 items-center justify-center rounded-full border border-white/20 text-[#cfe3f3] hover:bg-white/10 hover:text-white"
        >
          <Bell className="size-4" />
          {unread.length > 0 && (
            <span className="absolute -right-1 -top-1 min-w-4 rounded-full bg-[var(--bb-orange-deep)] px-1 text-[10px] font-bold leading-4 text-white">
              {unread.length}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="cc-brand w-80 p-0">
        <div className="border-b border-border px-3 py-2 text-sm font-semibold">Notifications</div>
        <ul className="max-h-96 overflow-y-auto">
          {items.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                onClick={() => {
                  void markRead([n.id]).then(() => q.refetch());
                  onOpen(n);
                }}
                className={cn(
                  "w-full px-3 py-2 text-left text-sm hover:bg-accent",
                  !n.read_at && "bg-[var(--bb-aqua)]/10",
                )}
              >
                <span className="block">{n.text}</span>
                <span className="text-xs text-muted-foreground">{fmtTime(n.created_at)}</span>
              </button>
            </li>
          ))}
          {!items.length && (
            <li className="px-3 py-4 text-sm text-muted-foreground">No notifications yet.</li>
          )}
        </ul>
        {unread.length > 1 && (
          <button
            type="button"
            className="w-full border-t border-border px-3 py-2 text-left text-xs font-semibold text-primary"
            onClick={() => void markRead(null).then(() => q.refetch())}
          >
            Mark all as read
          </button>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export const queueCount = (d: MkData) =>
  d.content.filter((c) => c.status === "ready_to_schedule").length;
