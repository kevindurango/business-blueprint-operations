// Marketing: the content calendar, approvals, campaigns and (for managers) who has access; for video editors their
// submissions, and for schedulers the "Ready to schedule" queue; "Revisions Needed" lists videos sent back for changes.
// Only Marketing members and Command Centre admins get here; the database refuses everyone else anyway.
import { BatchDrawer } from "./Batch";
import type { Picked } from "@/lib/marketing/pick-files";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { fmtTime, plural, today } from "@/lib/cc/dates";
import { Card, ContentSkeleton, Empty, fieldClass, Section } from "@/components/cc/bits";
import { PageHero } from "@/components/cc/Hero";
import {
  canReview,
  canRevise,
  canSchedule,
  canSubmitVideo,
  removeMember,
  savePlatform,
  setMember,
  useMarketing,
  useMarketingLive,
  type MkData,
  type MkLevel,
} from "@/lib/marketing/data";
import { MarketingCalendar, Row } from "./Calendar";
import { CampaignsView } from "./Campaigns";
import { ContentPanel, useMkRun } from "./ContentPanel";
import {
  MySubmissions,
  queueCount,
  RequestChangesDrawer,
  revisionsCount,
  RevisionsView,
  ScheduleDrawer,
  ScheduleView,
  SubmitDrawer,
} from "./Intake";
import { isOverdue, isOpenWork } from "./parts";
import { fileByTypeFn } from "@/lib/marketing/drive.functions";

export type MkPart =
  "schedule" | "submissions" | "revisions" | "calendar" | "approvals" | "campaigns" | "access";
export const MK_PARTS: [MkPart, string][] = [
  ["submissions", "Upload"],
  ["schedule", "Schedule"],
  ["revisions", "Revisions Needed"],
  ["calendar", "Calendar"],
  ["approvals", "Approvals"],
  ["campaigns", "Campaigns"],
  ["access", "Access"],
];
/** Which tabs each level sees (the first is where they start). */
const PARTS_FOR: Record<MkLevel, MkPart[]> = {
  editor: ["submissions", "revisions", "calendar"],
  scheduler: ["schedule", "revisions", "calendar", "campaigns"],
  manager: ["schedule", "submissions", "revisions", "calendar", "approvals", "campaigns", "access"],
  member: ["calendar", "approvals", "campaigns"],
  approver: ["approvals", "calendar", "campaigns"],
};
export const partsFor = (level: MkLevel | null | undefined) => (level ? PARTS_FOR[level] : []);

type Panel =
  | { kind: "content"; id: string | null; defaults?: Record<string, unknown> }
  | { kind: "schedule"; id: string; date?: string }
  | { kind: "changes"; id: string; fromSchedule?: boolean }
  | { kind: "submit"; revise?: string; file?: File }
  | { kind: "batch"; picked: Picked };

export function MarketingView({
  part,
  onPart,
  tabs,
  focus,
  onFocusDone,
}: {
  part: MkPart;
  onPart: (p: MkPart) => void;
  /** Show the section's own tabs (the team view; admins use the Command Centre's sub-tabs). */
  tabs?: boolean;
  /** Open this content piece (from a notification or a link), then call onFocusDone. */
  focus?: string | null;
  onFocusDone?: () => void;
}) {
  const q = useMarketing(true);
  useMarketingLive(!!q.data?.level);
  const [panel, setPanel] = useState<Panel | null>(null);
  const d = q.data;
  const allowed = partsFor(d?.level);
  // The team view opens on this person's own first tab (Schedule for schedulers, Upload for editors).
  const started = useRef(false);
  useEffect(() => {
    if (!tabs || started.current || !d?.level) return;
    started.current = true;
    if (part !== allowed[0] && !focus) onPart(allowed[0]);
  }, [d?.level]); // eslint-disable-line react-hooks/exhaustive-deps
  // A tab this person can't use (e.g. after their level changed): go to their first one.
  useEffect(() => {
    if (d?.level && !allowed.includes(part)) onPart(allowed[0]);
  }, [d?.level, part]); // eslint-disable-line react-hooks/exhaustive-deps
  // Open the piece a notification or link points to.
  useEffect(() => {
    if (!focus || !d) return;
    const c = d.content.find((x) => x.id === focus);
    if (c) {
      if (c.uploaded_by && c.status === "revisions_required" && allowed.includes("revisions")) {
        onPart("revisions");
        if (canRevise(d, c)) setPanel({ kind: "submit", revise: c.id });
      } else if (
        c.uploaded_by &&
        canSchedule(d) &&
        (c.status === "ready_to_schedule" || c.status === "scheduled")
      ) {
        if (allowed.includes("schedule")) onPart("schedule");
        setPanel({ kind: "schedule", id: c.id });
      } else if (d.level === "editor") {
        onPart("submissions");
      } else {
        setPanel({ kind: "content", id: c.id });
      }
    }
    onFocusDone?.();
  }, [focus, !!d]); // eslint-disable-line react-hooks/exhaustive-deps

  if (q.isLoading) return <ContentSkeleton label="Loading Marketing" />;
  if (q.isError)
    return (
      <div className="mt-6">
        <Empty>Couldn't load Marketing ({(q.error as Error).message}).</Empty>
      </div>
    );
  if (!d?.level)
    return (
      <div className="mt-6">
        <Empty>
          Marketing is only for Marketing team members. Ask a Command Centre admin if you need
          access.
        </Empty>
      </div>
    );

  const now = today();
  const live = d.content.filter((c) => c.status !== "archived");
  const mineToReview = live.filter(
    (c) =>
      c.status === "internal_review" &&
      canReview(d, c) &&
      (d.level !== "member" || c.reviewer_id === d.me || c.approver_id === d.me),
  );
  const myOpen = live.filter(
    (c) =>
      isOpenWork(c) &&
      (c.assignee_id === d.me || (d.collaboratorsOf.get(c.id) ?? []).includes(d.me ?? "")),
  );
  const overdue = live.filter((c) => isOverdue(c, now));
  const queued = queueCount(d);
  const myWaiting = live.filter(
    (c) => c.status === "ready_to_schedule" && c.uploaded_by === d.me,
  ).length;
  const revisions = revisionsCount(d);
  const visibleParts = MK_PARTS.filter(([p]) => allowed.includes(p)).sort(
    (a, b) => allowed.indexOf(a[0]) - allowed.indexOf(b[0]),
  );
  // Videos waiting to be (or already) scheduled open in the schedule drawer for schedulers.
  const open = (id: string, date?: string) => {
    const c = d.content.find((x) => x.id === id);
    if (
      c?.uploaded_by &&
      canSchedule(d) &&
      (c.status === "ready_to_schedule" || c.status === "scheduled")
    )
      setPanel({ kind: "schedule", id, date });
    else if (c?.uploaded_by && c.status === "revisions_required" && canRevise(d, c))
      setPanel({ kind: "submit", revise: id });
    else setPanel({ kind: "content", id });
  };
  // "+ New content": video editors (and managers) upload a video; "Plan a post" is the full form.
  const create = (defaults: Record<string, unknown> & { plan?: boolean }) => {
    const { plan, ...rest } = defaults;
    if (!plan && canSubmitVideo(d)) setPanel({ kind: "submit" });
    else setPanel({ kind: "content", id: null, defaults: rest });
  };
  const sub =
    d.level === "editor"
      ? `${plural(myWaiting, "piece")} waiting to be scheduled${revisions ? ` · ${revisions} sent back for changes` : ""}`
      : `${plural(live.length, "piece")} planned · ${canSchedule(d) ? `${queued} ready to schedule · ` : ""}${myOpen.length} with you · ${mineToReview.length} waiting for your review${overdue.length ? ` · ${overdue.length} overdue` : ""}`;

  return (
    <div>
      <PageHero compact title="Marketing" sub={sub}>
        {tabs && visibleParts.length > 1 && (
          <div className="flex w-fit flex-wrap gap-1 rounded-full border border-white/20 bg-white/10 p-1">
            {visibleParts.map(([p, label]) => (
              <button
                key={p}
                type="button"
                aria-pressed={part === p}
                onClick={() => onPart(p)}
                className={cn(
                  "rounded-full px-4 py-1.5 text-sm font-semibold transition",
                  part === p ? "bg-white text-[var(--bb-navy)]" : "text-[#cfe3f3] hover:text-white",
                )}
              >
                {label}
                {p === "approvals" && mineToReview.length ? ` (${mineToReview.length})` : ""}
                {p === "schedule" && queued ? ` (${queued})` : ""}
                {p === "revisions" && revisions ? ` (${revisions})` : ""}
              </button>
            ))}
          </div>
        )}
      </PageHero>

      <div className="mt-4">
        {part === "submissions" && (
          <MySubmissions
            d={d}
            onNew={(picked) =>
              picked && picked.files.length > 1
                ? setPanel({ kind: "batch", picked })
                : setPanel({ kind: "submit", file: picked?.files[0] })
            }
            onRevisions={() => onPart("revisions")}
          />
        )}
        {part === "schedule" && (
          <ScheduleView
            d={d}
            onOpen={open}
            onRequestChanges={(id) => setPanel({ kind: "changes", id })}
            onCreate={create}
          />
        )}
        {part === "revisions" && (
          <RevisionsView
            d={d}
            onUpload={(id) => setPanel({ kind: "submit", revise: id })}
            onNew={() => setPanel({ kind: "submit" })}
          />
        )}
        {part === "calendar" && d.level === "editor" && (
          <p className="mb-3 rounded-xl bg-card px-4 py-2.5 text-sm text-[var(--bb-navy)] shadow-[0_6px_18px_rgba(0,37,76,0.08)] ring-1 ring-[var(--bb-blue)]/20">
            <b>View only.</b> See what's scheduled and when. To add a video use{" "}
            <button
              type="button"
              className="font-semibold text-primary underline"
              onClick={() => setPanel({ kind: "submit" })}
            >
              + New content
            </button>
            ; the scheduler puts it on the calendar.
          </p>
        )}
        {part === "calendar" && (
          <MarketingCalendar
            d={d}
            onOpen={(id) => open(id)}
            onCreate={create}
            hideCreate={d.level === "editor"}
          />
        )}
        {part === "approvals" && (
          <Approvals d={d} waiting={mineToReview} onOpen={(id) => open(id)} />
        )}
        {part === "campaigns" && (
          <CampaignsView d={d} onOpen={(id) => open(id)} onCreate={create} />
        )}
        {part === "access" &&
          (d.level === "manager" ? (
            <Access d={d} />
          ) : (
            <Empty>Only Marketing managers manage access.</Empty>
          ))}
      </div>

      {panel?.kind === "content" && (
        <ContentPanel
          key={panel.id ?? "new"}
          d={d}
          id={panel.id}
          defaults={panel.defaults as never}
          onClose={() => setPanel(null)}
          onOpen={(id) => setPanel({ kind: "content", id })}
        />
      )}
      {panel?.kind === "schedule" && (
        <ScheduleDrawer
          key={`${panel.id}-${panel.date ?? ""}`}
          d={d}
          id={panel.id}
          date={panel.date}
          onClose={() => setPanel(null)}
          onRequestChanges={() => setPanel({ kind: "changes", id: panel.id, fromSchedule: true })}
        />
      )}
      {panel?.kind === "changes" && (
        <RequestChangesDrawer
          key={panel.id}
          d={d}
          id={panel.id}
          onClose={() => setPanel(null)}
          onBack={
            panel.fromSchedule ? () => setPanel({ kind: "schedule", id: panel.id }) : undefined
          }
        />
      )}
      {panel?.kind === "batch" && (
        <BatchDrawer
          files={panel.picked.files}
          folderName={panel.picked.folderName}
          skipped={panel.picked.skipped}
          onClose={() => setPanel(null)}
        />
      )}
      {panel?.kind === "submit" && (
        <SubmitDrawer
          key={panel.revise ?? "new"}
          d={d}
          revise={panel.revise ? d.content.find((c) => c.id === panel.revise) : undefined}
          initialFile={panel.file}
          onClose={() => setPanel(null)}
        />
      )}
    </div>
  );
}

function Approvals({
  d,
  waiting,
  onOpen,
}: {
  d: MkData;
  waiting: MkData["content"];
  onOpen: (id: string) => void;
}) {
  const othersWaiting = d.content.filter(
    (c) => c.status === "internal_review" && !waiting.includes(c),
  );
  const decided = [...d.approvals]
    .filter((a) => a.action !== "submitted")
    .reverse()
    .slice(0, 25);
  const title = (id: string) => d.content.find((c) => c.id === id)?.title ?? "Removed content";
  return (
    <div>
      <Section
        title="Waiting for your review"
        count={waiting.length}
        accent="warn"
        description="Open a piece to see its caption, files and publishing details, then approve it or request revisions (with feedback)."
      >
        {waiting.length ? (
          <div className="space-y-2">
            {waiting.map((c) => (
              <div key={c.id}>
                <Row
                  d={d}
                  c={c}
                  onOpen={onOpen}
                  extra={<span className="text-xs font-semibold text-primary">Review →</span>}
                />
                {c.caption && (
                  <p className="mx-3 mt-1 line-clamp-2 text-xs text-muted-foreground">
                    “{c.caption}”
                  </p>
                )}
              </div>
            ))}
          </div>
        ) : (
          <Empty>Nothing is waiting for you.</Empty>
        )}
      </Section>
      {othersWaiting.length > 0 && (
        <Section title="Waiting for someone else" count={othersWaiting.length}>
          <div className="space-y-2">
            {othersWaiting.map((c) => (
              <Row key={c.id} d={d} c={c} onOpen={onOpen} />
            ))}
          </div>
        </Section>
      )}
      <Section title="Recent decisions" count={decided.length}>
        {decided.length ? (
          <ul className="divide-y divide-border">
            {decided.map((a) => (
              <li key={a.id} className="py-2 text-sm">
                <button
                  type="button"
                  className="text-left font-medium hover:underline"
                  onClick={() => onOpen(a.content_id)}
                >
                  {title(a.content_id)}
                </button>
                <span
                  className={cn(
                    "ml-2 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                    a.action === "approved"
                      ? "bg-emerald-100 text-emerald-900"
                      : "bg-orange-100 text-orange-900",
                  )}
                >
                  {a.action === "approved" ? "Approved" : "Revisions requested"} · revision{" "}
                  {a.revision}
                </span>
                <div className="text-xs text-muted-foreground">
                  {a.by_label} · {fmtTime(a.at)}
                  {a.feedback ? ` · “${a.feedback.slice(0, 140)}”` : ""}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No reviews yet.</Empty>
        )}
      </Section>
    </div>
  );
}

const LEVELS: [MkLevel, string, string][] = [
  ["manager", "Manager", "Everything: assign, review, schedule, campaigns, access"],
  [
    "scheduler",
    "Scheduler",
    "The Ready to schedule queue: set the date, platforms and caption (counts as approval)",
  ],
  [
    "editor",
    "Video editor",
    "Upload finished content for scheduling; sees only their own submissions",
  ],
  ["member", "Member", "Create content, work on their own, submit for review"],
  ["approver", "Approver", "Review: approve or request revisions"],
];

/** Re-files every uploaded file into its content type's Drive subfolder: for uploads that stayed in the main
 *  Marketing folder (e.g. while n8n couldn't move files). Files already in the right folder are left as they are. */
function DriveSort({ d }: { d: MkData }) {
  const files = d.content.filter((c) => c.drive_file_id);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ moved: number; failed: number; error?: string } | null>(null);
  const [at, setAt] = useState(0);
  const go = async () => {
    setBusy(true);
    setDone(null);
    let moved = 0;
    let failed = 0;
    let error: string | undefined;
    for (const [i, c] of files.entries()) {
      setAt(i + 1);
      const r = await fileByTypeFn({ data: { id: c.id } }).catch((e: unknown) => ({
        ok: false as const,
        error: e instanceof Error ? e.message : "No answer",
      }));
      if (r.ok) moved++;
      else {
        failed++;
        error ??= "error" in r ? r.error : undefined;
        // The same problem will stop the rest too: don't hammer n8n.
        if (failed >= 3 && !moved) break;
      }
    }
    setBusy(false);
    setDone({ moved, failed, error });
  };
  return (
    <Section
      title="Google Drive folders"
      description="Uploads are filed into a subfolder named after their content type (Carousel, Short Reel, …). If some stayed in the main Marketing folder, sort them here. Files already in the right folder aren't touched."
    >
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={busy || !files.length} onClick={() => void go()}>
          {busy ? `Sorting ${at} of ${files.length}…` : "Sort Drive files into type folders"}
        </Button>
        <span className="text-sm text-muted-foreground">
          {plural(files.length, "uploaded file")}
        </span>
      </div>
      {done && (
        <div
          role="status"
          className={cn(
            "mt-3 rounded-lg border p-3 text-sm",
            done.failed ? "border-destructive/40 bg-destructive/5" : "border-border",
          )}
        >
          {done.failed
            ? `${done.moved} filed, ${done.failed} couldn't be moved.`
            : `All ${plural(done.moved, "file")} are in their type folders.`}
          {done.error && <p className="mt-1 text-muted-foreground">{done.error}</p>}
        </div>
      )}
    </Section>
  );
}

function Access({ d }: { d: MkData }) {
  const run = useMkRun();
  const [person, setPerson] = useState("");
  const [level, setLevel] = useState<MkLevel>("member");
  const [plat, setPlat] = useState("");
  const name = (id: string) => d.people.find((p) => p.id === id)?.name ?? "Someone";
  const outside = d.people.filter((p) => p.active && !d.members.some((m) => m.person_id === p.id));
  const members = [...d.members].sort((a, b) => name(a.person_id).localeCompare(name(b.person_id)));
  return (
    <div>
      <Section
        title="Who has Marketing access"
        count={members.length}
        description="Command Centre admins always have full (manager) access. Everyone else needs to be added here; nobody gets access from their name or job title."
      >
        <ul className="divide-y divide-border">
          {members.map((m) => (
            <li key={m.person_id} className="flex flex-wrap items-center gap-3 py-2">
              <span className="min-w-0 flex-1 font-medium">{name(m.person_id)}</span>
              <select
                aria-label={`Level for ${name(m.person_id)}`}
                className={cn(fieldClass, "w-40")}
                value={m.level}
                onChange={(e) =>
                  void run(
                    () => setMember(m.person_id, e.target.value as MkLevel, ""),
                    "Access updated",
                  )
                }
              >
                {LEVELS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  void run(
                    () => removeMember(m.person_id),
                    `${name(m.person_id)} no longer has Marketing access`,
                  )
                }
              >
                Remove
              </Button>
            </li>
          ))}
          {!members.length && <li className="py-2 text-sm text-muted-foreground">No one yet.</li>}
        </ul>
        <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-border pt-4">
          <label className="min-w-0 flex-[2_1_12rem] text-xs text-muted-foreground">
            Add someone
            <select
              className={cn(fieldClass, "mt-1")}
              value={person}
              onChange={(e) => setPerson(e.target.value)}
            >
              <option value="">Choose a team member</option>
              {outside.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.role_title ? ` · ${p.role_title}` : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-0 flex-[1_1_9rem] text-xs text-muted-foreground">
            As
            <select
              className={cn(fieldClass, "mt-1")}
              value={level}
              onChange={(e) => setLevel(e.target.value as MkLevel)}
            >
              {LEVELS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <Button
            disabled={!person}
            onClick={() =>
              void run(async () => {
                await setMember(person, level, "");
                setPerson("");
              }, "Added to Marketing")
            }
          >
            Add
          </Button>
        </div>
        <ul className="mt-3 space-y-0.5 text-xs text-muted-foreground">
          {LEVELS.map(([v, l, why]) => (
            <li key={v}>
              <b className="text-foreground">{l}:</b> {why}.
            </li>
          ))}
        </ul>
      </Section>

      <DriveSort d={d} />

      <Section
        title="Platforms"
        count={d.platforms.length}
        description="The publishing platforms content can be tagged with. Turning one off keeps it on existing content."
      >
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {d.platforms.map((p) => (
            <Card key={p.id} className="flex items-center gap-2 p-3">
              <span
                className={cn(
                  "min-w-0 flex-1 truncate",
                  !p.active && "text-muted-foreground line-through",
                )}
              >
                {p.label}
              </span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  void run(
                    () => savePlatform({ ...p, active: !p.active }),
                    p.active ? "Turned off" : "Turned on",
                  )
                }
              >
                {p.active ? "Turn off" : "Turn on"}
              </Button>
            </Card>
          ))}
        </div>
        <div className="mt-3 flex gap-2">
          <input
            aria-label="New platform"
            className={cn(fieldClass, "max-w-xs")}
            placeholder="e.g. Threads"
            value={plat}
            onChange={(e) => setPlat(e.target.value)}
          />
          <Button
            variant="outline"
            disabled={!plat.trim()}
            onClick={() =>
              void run(async () => {
                const id = plat
                  .trim()
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, "-")
                  .replace(/^-|-$/g, "")
                  .slice(0, 40);
                if (!id) throw new Error("Use letters or numbers.");
                if (d.platforms.some((x) => x.id === id))
                  throw new Error("That platform is already there.");
                await savePlatform({
                  id,
                  label: plat.trim(),
                  sort: d.platforms.length + 1,
                  active: true,
                });
                setPlat("");
              }, "Platform added")
            }
          >
            Add platform
          </Button>
        </div>
      </Section>
    </div>
  );
}
