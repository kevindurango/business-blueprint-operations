import { useEffect, useState, type FormEvent } from "react";
import { confirmAction } from "@/components/ConfirmHost";
import { ChevronDown, Layers, Paperclip } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { dayDiff, fmtDate, fmtTime } from "@/lib/cc/dates";
import { titleDate } from "@/lib/cc/checkin";
import { firstName, isOpen, late } from "@/lib/cc/compute";
import { bundleTasks, type MyItem } from "@/lib/cc/my-tasks";
import * as act from "@/lib/cc/data";
import { dropTasks, statusPatch } from "@/lib/cc/data";
import {
  PRIORITIES,
  PRIORITY_LABEL,
  STATUSES,
  STATUS_LABEL,
  type Task,
  type TaskStatus,
} from "@/lib/cc/types";
import {
  Avatar,
  DuePill,
  Pill,
  PriorityPill,
  StatusPill,
  fieldClass,
  compactFieldClass,
} from "./bits";
import { useSelection } from "./Bulk";
import { useCc, useRun, undoToast } from "./context";
import { EvidenceBlock, LockNotice, SequencePanel, StepAdmin, stepState } from "./Steps";

export function TaskList({
  tasks,
  showPerson = false,
  empty = "None.",
  className,
  compact = false,
  bundle = false,
}: {
  tasks: Task[];
  showPerson?: boolean;
  empty?: string;
  className?: string;
  /** The same task for several dates (same person, wording and project) shows as one row. */
  bundle?: boolean;
  /** Shorter labels: "8 days late", "Waiting for Kevin" (the full wording shows on hover). */
  compact?: boolean;
}) {
  if (!tasks.length) return <p className="py-2 text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul
      className={cn(
        "cc-tasklist divide-y divide-border overflow-hidden rounded-xl border border-border bg-card",
        className,
      )}
    >
      {bundle
        ? bundleTasks(tasks).map((it) =>
            it.tasks.length === 1 ? (
              <TaskRow key={it.key} t={it.tasks[0]} showPerson={showPerson} compact={compact} />
            ) : (
              <BundleRow key={it.key} item={it} showPerson={showPerson} />
            ),
          )
        : tasks.map((t) => <TaskRow key={t.id} t={t} showPerson={showPerson} compact={compact} />)}
    </ul>
  );
}

/** Tasks split into labelled groups (most urgent first), each showing a few rows until expanded. */
export function TaskGroups({
  groups,
  showPerson = false,
  limit = 5,
  empty = "None.",
  compact = false,
  bundle = false,
}: {
  /** A folded group shows only its heading until opened. */
  groups: { label: string; tone?: "bad" | "warn" | "muted"; tasks: Task[]; folded?: boolean }[];
  showPerson?: boolean;
  limit?: number;
  empty?: string;
  compact?: boolean;
  bundle?: boolean;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const shown = groups.filter((g) => g.tasks.length);
  if (!shown.length) return <p className="py-2 text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="space-y-5">
      {shown.map((g) => {
        const all = open[g.label];
        // Rows are counted after combining repeats, so a combined row is never split.
        const items = bundle ? bundleTasks(g.tasks) : g.tasks.map((t) => ({ tasks: [t] }));
        const rows = (all ? items : items.slice(0, limit)).flatMap((i) => i.tasks);
        const hidden = g.folded && !all;
        return (
          <div key={g.label}>
            <h3
              className={cn(
                "mb-2 flex items-center text-xs font-semibold uppercase tracking-wide",
                g.tone === "bad"
                  ? "text-[var(--bb-bad-ink)]"
                  : g.tone === "warn"
                    ? "text-[var(--bb-warn-ink)]"
                    : "text-muted-foreground",
              )}
            >
              {g.label}
              <span className="ml-2 inline-flex min-w-6 items-center justify-center rounded-full bg-muted px-2 py-0.5 font-sans text-xs font-semibold tabular-nums text-muted-foreground">
                {g.tasks.length}
              </span>
              {g.folded && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-2 h-7 font-sans normal-case tracking-normal"
                  aria-expanded={!hidden}
                  onClick={() => setOpen((x) => ({ ...x, [g.label]: !all }))}
                >
                  {hidden ? "Show" : "Hide"}
                </Button>
              )}
            </h3>
            {!hidden && (
              <TaskList tasks={rows} showPerson={showPerson} compact={compact} bundle={bundle} />
            )}
            {!g.folded && items.length > limit && (
              <Button
                size="sm"
                variant="ghost"
                className="mt-1"
                onClick={() => setOpen((x) => ({ ...x, [g.label]: !all }))}
              >
                {all ? "Show fewer" : `Show all ${g.tasks.length}`}
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function TaskRow({
  t,
  showPerson = false,
  defaultOpen = false,
  compact = false,
}: {
  t: Task;
  showPerson?: boolean;
  defaultOpen?: boolean;
  compact?: boolean;
}) {
  const { m, actor, nav } = useCc();
  const run = useRun();
  const [open, setOpen] = useState(defaultOpen);
  const adminMode = actor.isAdmin && nav.mode === "admin";
  const person = m.person(t.person_id);
  const scheduled = adminMode && m.isScheduled(t) ? m.activation(t) : null;
  const locked = m.isLocked(t);
  const waiting = m.waitingFor(t);
  const main = m.mainOf(t);
  const steps = m.stepsOf(t.id);
  const stepCause =
    adminMode && steps.length ? steps.map((x) => m.delayCause(x)).find(Boolean) : null;
  const sel = useSelection();
  const selectable = adminMode && !!sel;
  const selected = !!sel?.ids.has(t.id);
  // Quick status: the person's own task, or any task for an admin. A task that follows its steps, or is
  // locked for a team member, or needs evidence first, is changed from its details instead.
  const me = m.data.myPersonId;
  const canUpdate = actor.isAdmin || (t.person_id === me && !t.restricted);
  const quick = canUpdate && !m.isMain(t);
  const lockedForMe = locked && !actor.isAdmin;
  const evidenceMissing = !!t.evidence && !m.hasEvidence(t) && !actor.isAdmin;
  const refs = m.evidenceOf(t.id).length;
  // Bumped to open the "Work & references" form (after marking done, from the toast's button).
  // A done task often moves to another list, so the toast asks by event whichever row shows it now.
  const [addRef, setAddRef] = useState(0);
  useEffect(() => {
    const onAsk = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== t.id) return;
      setOpen(true);
      setAddRef((n) => n + 1);
    };
    window.addEventListener(ADD_REF_EVENT, onAsk);
    return () => window.removeEventListener(ADD_REF_EVENT, onAsk);
  }, [t.id]);
  const offerRef = () => window.dispatchEvent(new CustomEvent(ADD_REF_EVENT, { detail: t.id }));
  // Back to how it was (Undo on the confirmation).
  const undoStatus = () =>
    void run(() => act.setStatus(t.id, t.status, t.blocked_reason ?? ""), "Undone", {
      patch: statusPatch(t.id, t.status, t.blocked_reason ?? ""),
    });
  const setStatus = (s: TaskStatus) => {
    if (s === t.status) return;
    if (s === "blocked") return setOpen(true); // needs a reason: opens the details
    if (s === "done")
      return void run(() => act.setStatus(t.id, s), undefined, {
        patch: statusPatch(t.id, s),
      }).then((ok) => ok && doneToast("Done. Nice work.", refs ? null : offerRef, undoStatus));
    void run(() => act.setStatus(t.id, s), undefined, { patch: statusPatch(t.id, s) }).then(
      (ok) => ok && undoToast(`Saved: ${STATUS_LABEL[s]}`, undoStatus),
    );
  };
  const remove = () => removeWithCheck(actor, t, run);

  return (
    <li
      id={`task-${t.id}`}
      className={cn(
        "group bg-card",
        locked && "bg-muted/40",
        // Overdue rows carry a bar down the left so they're seen first in any list.
        late(t) && !t.needs_confirmation && "border-l-4 border-l-[var(--bb-orange-deep)]",
      )}
    >
      <div
        className={cn(
          "flex items-start gap-3 px-4 py-3 transition-colors hover:bg-muted/30",
          selected && "bg-[var(--bb-blue)]/5",
        )}
      >
        {selectable && (
          <input
            type="checkbox"
            className="mt-1 size-4 shrink-0 accent-[var(--bb-blue)]"
            aria-label={`Select ${t.title}`}
            checked={selected}
            onChange={() => sel!.toggle(t.id)}
          />
        )}
        {quick && (
          <button
            type="button"
            aria-label={t.status === "done" ? `Mark not done: ${t.title}` : `Mark done: ${t.title}`}
            title={
              t.status === "done"
                ? "Mark not done"
                : lockedForMe
                  ? "Waiting for a previous step or a confirmation"
                  : evidenceMissing
                    ? "Add the required evidence first (open the task)"
                    : "Mark done"
            }
            disabled={t.status !== "done" && (lockedForMe || evidenceMissing)}
            onClick={() => setStatus(t.status === "done" ? "not_started" : "done")}
            className={cn(
              "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-40",
              t.status === "done"
                ? "border-[var(--bb-green)] bg-[var(--bb-green)] text-white"
                : "border-muted-foreground/40 text-transparent hover:border-[var(--bb-green)] hover:text-[var(--bb-green)]",
            )}
          >
            ✓
          </button>
        )}
        <button
          type="button"
          className="min-w-0 flex-1 text-left"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
        >
          <div
            className={cn(
              "text-[15px] font-medium leading-snug",
              t.status === "done" && "text-muted-foreground line-through",
              locked && "text-muted-foreground",
            )}
          >
            {t.title}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {locked ? (
              <Pill className="bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {waiting.length ? "🔒 Waiting for a previous step" : "🔒 Waiting for confirmation"}
              </Pill>
            ) : t.status !== "not_started" ? (
              // "Not started" is the default, so it isn't shown.
              <StatusPill status={t.status} />
            ) : null}
            <PriorityPill t={t} />
            {(t.due || t.status === "done") && (
              <span title={compact ? m.dueText(t) : undefined} className="inline-flex">
                <DuePill t={t} text={compact ? shortDue(t, m.dueText(t)) : m.dueText(t)} />
              </span>
            )}
            {adminMode && t.restricted && <Pill className="cc-tone-mgmt">Management only</Pill>}
            {refs > 0 && (
              <Pill className="border border-border text-muted-foreground">
                <Paperclip className="mr-0.5 inline size-3 align-[-1px]" aria-hidden />
                {refs}
                <span className="sr-only"> work references attached</span>
              </Pill>
            )}
            {t.source === "team" && (
              <Pill className="cc-tone-info">
                Added by {firstName(m.person(t.created_by)) || "the team"}
              </Pill>
            )}
            {adminMode && main && (
              <Pill className="border border-border text-muted-foreground">
                Step {m.stepsOf(main.id).indexOf(t) + 1} of {m.stepsOf(main.id).length} ·{" "}
                {main.title.slice(0, 40)}
              </Pill>
            )}
            {adminMode && steps.length > 0 && (
              <Pill className="cc-tone-info">
                {steps.filter((x) => x.status === "done").length} of {steps.length} steps done
                {steps.find((x) => isOpen(x) && !m.isLocked(x))
                  ? ` · now: ${stepState(
                      m,
                      steps.find((x) => isOpen(x) && !m.isLocked(x))!,
                    ).label.toLowerCase()} (${firstName(m.person(steps.find((x) => isOpen(x) && !m.isLocked(x))!.person_id)) || "unassigned"})`
                  : ""}
              </Pill>
            )}
            {stepCause && (
              <Pill className="cc-tone-bad">
                Delayed by: {stepCause.title.slice(0, 40)} (
                {firstName(m.person(stepCause.person_id)) || "unassigned"})
              </Pill>
            )}
            {scheduled && (
              <Pill className="border border-dashed border-border text-muted-foreground">
                Scheduled · active from {fmtDate(scheduled.date)}
              </Pill>
            )}
            <span className="text-xs text-muted-foreground">
              {showPerson && (
                <span className="inline-flex items-center gap-1.5 align-middle">
                  <Avatar name={person?.name} size={18} />
                  {person?.name ?? "Unassigned"}
                </span>
              )}
              {showPerson && " · "}
              {m.where(t)}
              {compact && waiting.length > 0 && (
                <span
                  title={waiting
                    .map((p) => `${firstName(m.person(p.person_id)) || "someone"}: ${p.title}`)
                    .join("; ")}
                >
                  {" "}
                  · Waiting for{" "}
                  {nameList([
                    ...new Set(waiting.map((p) => firstName(m.person(p.person_id)) || "someone")),
                  ])}
                </span>
              )}
              {!compact && waiting.length > 0 && (
                <>
                  {" "}
                  · Waiting for{" "}
                  {waiting
                    .map((p) => `${firstName(m.person(p.person_id)) || "someone"}: ${p.title}`)
                    .join("; ")}
                </>
              )}
              {m.pendingGates(t).length > 0 && (
                <>
                  {" "}
                  · Waiting for confirmation:{" "}
                  {m
                    .pendingGates(t)
                    .map((g) => g.name)
                    .join("; ")}
                </>
              )}
              {t.status === "blocked" && t.blocked_reason && <> · Blocked: {t.blocked_reason}</>}
              {t.status === "done" && t.completed_by && <> · Marked done by {t.completed_by}</>}
            </span>
          </div>
          {steps.length > 0 && (
            // The steps as bullets, so a main task shows who has each part at a glance.
            <ul
              className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-muted-foreground"
              aria-label="Steps"
            >
              {steps.map((x) => (
                <li key={x.id} className={cn(x.status === "done" && "line-through")}>
                  <span className="text-foreground/80">{x.title}</span> ·{" "}
                  {firstName(m.person(x.person_id)) || "unassigned"} ·{" "}
                  {stepState(m, x).label.toLowerCase()}
                </li>
              ))}
            </ul>
          )}
        </button>
        {quick && t.status !== "done" && (
          <select
            aria-label={`Status of ${t.title}`}
            className={cn(
              compactFieldClass,
              "hidden shrink-0 cursor-pointer font-medium sm:block",
              // Tinted by status, so "Not started" on every row stays quiet.
              t.status === "in_progress"
                ? "cc-tone-info border-transparent"
                : t.status === "blocked"
                  ? "cc-tone-bad border-transparent"
                  : "border-transparent bg-muted/60 text-muted-foreground hover:border-border",
            )}
            value={t.status}
            disabled={lockedForMe}
            title={lockedForMe ? "Waiting for a previous step or a confirmation" : undefined}
            onChange={(e) => setStatus(e.target.value as TaskStatus)}
          >
            <option value="not_started">Not started</option>
            <option value="in_progress">In progress</option>
            <option value="blocked">Blocked…</option>
            <option value="done" disabled={evidenceMissing}>
              Done
            </option>
          </select>
        )}
        {adminMode && (
          <Button
            size="sm"
            variant="ghost"
            // Quiet until the row is hovered or focused (always shown on touch screens).
            className="text-muted-foreground transition-opacity hover:text-[var(--bb-bad-ink)] focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:hover)]:opacity-0"
            onClick={remove}
          >
            Remove
          </Button>
        )}
      </div>
      {open && <TaskBody t={t} addRef={addRef} onOfferRef={offerRef} />}
    </li>
  );
}

const ADD_REF_EVENT = "cc-add-ref";

/** "8 days late" instead of "Overdue 8 days (Mon, 14 Dec)"; other wording is already short. */
/** "Kevin", "Kevin and Lyn", "Kevin, Lyn and Albert". */
function nameList(names: string[]): string {
  if (names.length < 2) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function shortDue(t: Task, full: string): string {
  const n = dayDiff(t.due);
  if (t.status === "done" || t.needs_confirmation || n === null || n >= 0) return full;
  return `${-n === 1 ? "1 day" : `${-n} days`} late`;
}

/** "Done" message; when nothing is attached yet, with a button to add a link, file or note. */
/** Removes a task. Admins get an Undo afterwards; anyone else can't bring it back, so they're asked first. */
async function removeWithCheck(actor: act.Actor, t: Task, run: ReturnType<typeof useRun>) {
  if (
    !actor.isAdmin &&
    !(await confirmAction({
      title: "Remove this task?",
      description: `"${t.title.slice(0, 80)}" will be removed. Only an admin can bring it back.`,
      confirm: "Remove task",
      destructive: true,
    }))
  )
    return;
  void run(
    () =>
      act.removeTask(actor, t).then((at) => {
        const msg = `Removed: ${t.title.slice(0, 60)}`;
        if (at && actor.isAdmin)
          undoToast(
            msg,
            () => void run(() => act.restoreTask(actor, { ...t, removed_at: at }), "Restored"),
          );
        else toast.success(msg);
      }),
    undefined,
    { patch: dropTasks(t.id) },
  );
}

function doneToast(msg: string, offer: (() => void) | null, undo: () => void) {
  undoToast(msg, undo, offer ? { label: "Add a link or note", onClick: offer } : undefined);
}

function TaskBody({ t, addRef, onOfferRef }: { t: Task; addRef: number; onOfferRef: () => void }) {
  const { m, actor, nav } = useCc();
  const run = useRun();
  const adminMode = actor.isAdmin && nav.mode === "admin";
  const me = m.data.myPersonId;
  const person = m.person(t.person_id);
  const project = m.project(t.project_id);
  const ms = m.milestone(t.milestone_id);
  const canUpdate = actor.isAdmin || (t.person_id === me && !t.restricted);
  const ownTask = !actor.isAdmin && t.source === "team" && t.created_by === me;
  const canEditText =
    adminMode ||
    ownTask ||
    (actor.isAdmin && t.source === "team" && t.created_by === nav.previewId);
  const isWorkflow = t.original_due !== null;
  const locked = m.isLocked(t);
  const lockedForMe = locked && !actor.isAdmin;
  const needsEvidence = !!t.evidence && !m.hasEvidence(t);
  const isMain = m.isMain(t);
  const [blocking, setBlocking] = useState(false);
  const [editing, setEditing] = useState(false);
  const notes = m.taskNotes(t.id).filter((n) => adminMode || !n.internal);
  const history = (act.useHistory("task", t.id).data ?? []).filter((a) => adminMode || !a.internal);
  const forName = actor.onBehalfOf ? firstName(m.person(actor.onBehalfOf)) : undefined;

  const changeStatus = (s: TaskStatus, reason = "") => {
    if (s === t.status && s !== "blocked") return;
    if (s === "blocked" && !reason) return setBlocking(true);
    const onBehalf = actor.isAdmin && t.person_id && t.person_id !== me ? firstName(person) : null;
    const undo = () =>
      void run(() => act.setStatus(t.id, t.status, t.blocked_reason ?? ""), "Undone", {
        patch: statusPatch(t.id, t.status, t.blocked_reason ?? ""),
      });
    if (s === "done")
      return void run(() => act.setStatus(t.id, s, reason), undefined, {
        patch: statusPatch(t.id, s, reason),
      }).then((ok) => {
        if (!ok) return;
        setBlocking(false);
        doneToast(
          onBehalf ? `Done, recorded as ${actor.byLabel} for ${onBehalf}` : "Done. Nice work.",
          m.evidenceOf(t.id).length || isMain ? null : onOfferRef,
          undo,
        );
      });
    void run(() => act.setStatus(t.id, s, reason), undefined, {
      patch: statusPatch(t.id, s, reason),
    }).then((ok) => {
      if (!ok) return;
      setBlocking(false);
      undoToast(`Saved: ${STATUS_LABEL[s]}`, undo);
    });
  };

  const activation = m.activation(t);
  const activeText = !activation
    ? "Active now (no activation date)"
    : m.isScheduled(t)
      ? `${fmtDate(activation.date)} · Scheduled · in ${dayDiff(activation.date)} days`
      : activation.date > m.now && m.mustShow(t)
        ? "Showing early (overdue, blocked, decision or due within 7 days)"
        : `Active since ${fmtDate(activation.date)}`;

  const msCount = ms ? m.counts(m.msTasks(ms.id)) : null;

  return (
    <div className="border-t border-border bg-surface/60 px-4 py-4 text-sm">
      {editing ? (
        <EditText t={t} onDone={() => setEditing(false)} />
      ) : (
        <p className="whitespace-pre-wrap text-muted-foreground">
          {t.description || "No description yet."}
        </p>
      )}

      <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Assigned to</dt>
        <dd>{person?.name ?? "Unassigned"}</dd>
        <dt className="text-muted-foreground">Project</dt>
        <dd>
          {project
            ? `${project.name}${project.goal ? ` · ${project.goal}` : ""}`
            : "No project yet · day-to-day"}
        </dd>
        {project && (
          <>
            <dt className="text-muted-foreground">Project lead</dt>
            <dd>{m.person(project.lead_id)?.name ?? "No lead"}</dd>
          </>
        )}
        {ms && msCount && (
          <>
            <dt className="text-muted-foreground">Milestone</dt>
            <dd>
              {ms.name}
              {ms.due && ` · due ${fmtDate(ms.due)}`} · {msCount.done} of {msCount.total} tasks done
            </dd>
          </>
        )}
        {isWorkflow ? (
          <>
            <dt className="text-muted-foreground">Original due</dt>
            <dd>
              {t.original_due ? fmtDate(t.original_due) : "Date to confirm"}
              {t.rule && ` · ${t.rule}`}
            </dd>
            {t.due && t.original_due && t.due !== t.original_due && (
              <>
                <dt className="text-muted-foreground">Due</dt>
                <dd>{fmtDate(t.due)} · brought forward (see history)</dd>
              </>
            )}
            {t.revised_due && (
              <>
                <dt className="text-muted-foreground">Revised target</dt>
                <dd>
                  {fmtDate(t.revised_due)}
                  {t.revised_by && ` · agreed by ${t.revised_by}`}
                </dd>
              </>
            )}
          </>
        ) : (
          <>
            <dt className="text-muted-foreground">Due</dt>
            <dd>{t.due ? fmtDate(t.due) : "No due date"}</dd>
          </>
        )}
        {t.source_label && (
          <>
            <dt className="text-muted-foreground">Source</dt>
            <dd>
              {t.source_label}
              {t.owner_role && ` · owner in source: ${t.owner_role}`}
              {t.source_flag && ` ⚠ ${t.source_flag}`}
            </dd>
          </>
        )}
        {adminMode && (
          <>
            <dt className="text-muted-foreground">Active from</dt>
            <dd>
              {activeText}
              {activation && ` (${activation.src})`}
            </dd>
          </>
        )}
        <dt className="text-muted-foreground">Priority</dt>
        <dd>{PRIORITY_LABEL[t.priority]}</dd>
        {t.follow_up && (
          <>
            <dt className="text-muted-foreground">Waiting on</dt>
            <dd>
              {m.person(t.follow_up.personId)?.name ?? "Someone"} (
              {t.follow_up.kind === "decision" ? "decision needed" : "action needed"})
            </dd>
          </>
        )}
      </dl>

      {canUpdate ? (
        <div className="mt-4 rounded-xl border border-border bg-card p-3">
          {actor.isAdmin && t.person_id && t.person_id !== me && (
            <p className="mb-2 text-xs text-muted-foreground">
              Update for {firstName(person)} (recorded as {actor.byLabel})
            </p>
          )}
          <LockNotice t={t} />
          {isMain ? (
            <p className="text-xs text-muted-foreground">
              This task follows its steps: it's done when every step is done.
            </p>
          ) : null}
          <div className="flex flex-wrap gap-1.5">
            {STATUSES.map((s) => (
              <Button
                key={s}
                size="sm"
                variant={t.status === s ? "default" : "outline"}
                disabled={
                  (s !== "not_started" && lockedForMe) ||
                  (s === "done" && needsEvidence && !actor.isAdmin)
                }
                title={
                  s !== "not_started" && lockedForMe
                    ? "Waiting for a previous step or a confirmation"
                    : s === "done" && needsEvidence && !actor.isAdmin
                      ? "Add the required evidence first"
                      : undefined
                }
                onClick={() => changeStatus(s)}
              >
                {STATUS_LABEL[s]}
              </Button>
            ))}
          </div>
          {needsEvidence && isOpen(t) && !locked && (
            <p className="mt-1 text-xs text-[var(--bb-warn-ink)]">
              {actor.isAdmin
                ? "Required evidence isn't added yet: marking it done now is recorded as an admin override."
                : "Add the required evidence below before marking this done."}
            </p>
          )}
          {blocking && (
            <form
              className="mt-2 flex gap-2"
              onSubmit={(e: FormEvent<HTMLFormElement>) => {
                e.preventDefault();
                const reason = String(new FormData(e.currentTarget).get("reason") ?? "").trim();
                if (reason) changeStatus("blocked", reason);
              }}
            >
              <input
                name="reason"
                required
                maxLength={1000}
                placeholder="What's blocking it?"
                className={fieldClass}
                autoFocus
              />
              <Button size="sm" type="submit">
                Save
              </Button>
            </form>
          )}
          {t.needs_confirmation && isOpen(t) && (dayDiff(t.due) ?? 0) < 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--bb-warn-ink)]">
              The original date has passed: done already, or still to do?
              {adminMode && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    void run(() =>
                      act.updateTask(
                        actor,
                        t.id,
                        { needs_confirmation: false },
                        "Confirmed not done: now overdue against the original date",
                      ),
                    )
                  }
                >
                  Confirm: not done yet (overdue)
                </Button>
              )}
            </div>
          )}
          {adminMode && (
            <AdminFields t={t} isWorkflow={isWorkflow} onEdit={() => setEditing(true)} />
          )}
          {!adminMode && canEditText && !editing && (
            <div className="mt-3 flex gap-2">
              <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
                Edit title and description
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void removeWithCheck(actor, t, run)}>
                Remove
              </Button>
            </div>
          )}
        </div>
      ) : (
        <p className="mt-4 text-xs text-muted-foreground">
          Only {person?.name ?? "the assignee"} or an admin can update this task.
        </p>
      )}

      <EvidenceBlock t={t} canUpdate={canUpdate && !isMain} autoAdd={addRef} />
      {adminMode && t.parent_id && <StepAdmin t={t} />}
      {adminMode && !t.parent_id && <SequencePanel t={t} />}

      <div className="mt-4">
        <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Notes and progress
        </h4>
        {notes.length ? (
          <ul className="space-y-2">
            {notes.map((n) => (
              <li
                key={n.id}
                className={cn(
                  "rounded-lg border border-border p-2",
                  n.internal && "border-violet-300 bg-violet-50 dark:bg-violet-950/30",
                )}
              >
                <p className="whitespace-pre-wrap">{n.text}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {n.by_label}
                  {n.on_behalf_of && ` for ${firstName(m.person(n.on_behalf_of))}`} ·{" "}
                  {fmtTime(n.at)}
                  {n.internal && " · internal, Admin only"}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">No notes yet.</p>
        )}
        {canUpdate && <NoteForm t={t} adminMode={adminMode} forName={forName} />}
      </div>

      {history.length > 0 && (
        <details className="mt-4">
          <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Activity ({history.length})
          </summary>
          <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
            {history.map((h) => (
              <li key={h.id}>
                {fmtTime(h.at)} · {h.by_label}
                {h.on_behalf_of && ` for ${firstName(m.person(h.on_behalf_of))}`}: {h.text}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function NoteForm({ t, adminMode, forName }: { t: Task; adminMode: boolean; forName?: string }) {
  const { actor } = useCc();
  const run = useRun();
  const [text, setText] = useState("");
  const [internal, setInternal] = useState(false);
  return (
    <form
      className="mt-2 space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        const v = text.trim();
        if (!v) return;
        void run(
          () => act.addNote(actor, t.id, v.slice(0, 4000), internal),
          internal
            ? "Internal note added (Admin only)"
            : forName
              ? `Note added for ${forName}`
              : "Note added",
        ).then((ok) => ok && setText(""));
      }}
    >
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={4000}
        rows={2}
        placeholder="Add a progress note"
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" type="submit" disabled={!text.trim()}>
          Add note
        </Button>
        {adminMode && (
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={internal}
              onChange={(e) => setInternal(e.target.checked)}
            />{" "}
            Internal (Admin only, hidden from the team view)
          </label>
        )}
      </div>
    </form>
  );
}

function EditText({ t, onDone }: { t: Task; onDone: () => void }) {
  const { actor } = useCc();
  const run = useRun();
  const [title, setTitle] = useState(t.title);
  const [description, setDescription] = useState(t.description);
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) return toast.error("Give the task a title");
        void run(
          () => act.editTaskText(actor, t, title.trim().slice(0, 300), description.slice(0, 4000)),
          "Saved",
        ).then((ok) => ok && onDone());
      }}
    >
      <input
        className={fieldClass}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={300}
        required
        aria-label="Title"
      />
      <Textarea
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        maxLength={4000}
        rows={3}
        aria-label="Description"
      />
      <div className="flex gap-2">
        <Button size="sm" type="submit">
          Save
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function AdminFields({
  t,
  isWorkflow,
  onEdit,
}: {
  t: Task;
  isWorkflow: boolean;
  onEdit: () => void;
}) {
  const { m, actor } = useCc();
  const run = useRun();
  const msActive = m.msActiveFrom(m.milestone(t.milestone_id));
  const id = (s: string) => `${s}-${t.id}`;
  return (
    <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {isWorkflow ? (
        <div>
          <label htmlFor={id("rev")} className="mb-1 block text-xs text-muted-foreground">
            Revised target (original stays)
          </label>
          <input
            id={id("rev")}
            type="date"
            className={fieldClass}
            defaultValue={t.revised_due ?? ""}
            onBlur={(e) => {
              const v = e.target.value || null;
              if (v === t.revised_due) return;
              void run(() =>
                act.updateTask(
                  actor,
                  t.id,
                  { revised_due: v, revised_by: v ? actor.byLabel : null },
                  v
                    ? `Revised target set to ${fmtDate(v)} (original due ${t.original_due ? fmtDate(t.original_due) : "none"} kept)`
                    : "Revised target removed",
                ),
              );
            }}
          />
        </div>
      ) : (
        <div>
          <label htmlFor={id("due")} className="mb-1 block text-xs text-muted-foreground">
            Due date
          </label>
          <input
            id={id("due")}
            type="date"
            className={fieldClass}
            defaultValue={t.due ?? ""}
            onBlur={(e) => {
              const v = e.target.value || null;
              if (v === t.due) return;
              void run(() =>
                act.updateTask(
                  actor,
                  t.id,
                  { due: v },
                  v ? `Due date changed to ${fmtDate(v)}` : "Due date removed",
                ),
              );
            }}
          />
        </div>
      )}
      <div>
        <label htmlFor={id("prio")} className="mb-1 block text-xs text-muted-foreground">
          Priority
        </label>
        <select
          id={id("prio")}
          className={fieldClass}
          value={t.priority}
          onChange={(e) =>
            void run(() =>
              act.updateTask(
                actor,
                t.id,
                { priority: e.target.value as Task["priority"] },
                `Priority changed to ${PRIORITY_LABEL[e.target.value as Task["priority"]]}`,
              ),
            )
          }
        >
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABEL[p]}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={id("who")} className="mb-1 block text-xs text-muted-foreground">
          Reassign to
        </label>
        <select
          id={id("who")}
          className={fieldClass}
          value={t.person_id ?? ""}
          onChange={(e) => {
            const to = e.target.value || null;
            if (to === t.person_id) return;
            const from = m.person(t.person_id)?.name ?? "Unassigned";
            const toName = m.person(to)?.name ?? "Unassigned";
            void run(
              () =>
                act.updateTask(
                  actor,
                  t.id,
                  { person_id: to },
                  `Reassigned from ${from} to ${toName}`,
                ),
              `Reassigned to ${toName}`,
            );
          }}
        >
          <option value="">Unassigned</option>
          {m.people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · {m.stats(p.id).open} open
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={id("af")} className="mb-1 block text-xs text-muted-foreground">
          Active from (this task only)
        </label>
        <input
          id={id("af")}
          type="date"
          className={fieldClass}
          defaultValue={t.active_from ?? ""}
          onBlur={(e) => {
            const v = e.target.value || null;
            if (v === t.active_from) return;
            void run(
              () =>
                act.updateTask(
                  actor,
                  t.id,
                  { active_from: v },
                  v
                    ? `Active from set to ${fmtDate(v)}`
                    : "Task's own active-from date removed (follows the milestone)",
                ),
              v
                ? v > m.now
                  ? `Scheduled: shows in the workload from ${fmtDate(v)}`
                  : "Active now"
                : "Follows the milestone again",
            );
          }}
        />
        <p className="mt-1 text-[11px] text-muted-foreground">
          Leave blank to follow the milestone{msActive ? ` (${fmtDate(msActive.date)})` : ""}.
        </p>
      </div>
      <div className="sm:col-span-2 lg:col-span-4">
        <Button size="sm" variant="outline" onClick={onEdit}>
          Edit title and description
        </Button>
      </div>
    </div>
  );
}

/** The same task for several dates: one row with how many, how late and the dates; opens to each task. */
export function BundleRow({ item, showPerson = false }: { item: MyItem; showPerson?: boolean }) {
  const { m, actor, nav } = useCc();
  const sel = useSelection();
  const [open, setOpen] = useState(false);
  // Earliest first, so the dates read in order.
  const ts = [...item.tasks].sort(
    (a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999") || a.title.localeCompare(b.title),
  );
  const first = ts[0];
  const person = m.person(first.person_id);
  const lateCount = ts.filter(late).length;
  const worst = Math.min(...ts.map((t) => dayDiff(t.due) ?? 0));
  const dated = ts.map((t) => titleDate(t.title));
  const dates = ts.map((t, i) => dated[i] ?? (t.due ? fmtDate(t.due) : "no date"));
  // "3 sessions" for workflow tasks named by session date; "3 times" for repeats like a daily task.
  const unit = dated.every(Boolean) ? "sessions" : "times";
  const selectable = actor.isAdmin && nav.mode === "admin" && !!sel;
  const allSelected = selectable && ts.every((t) => sel!.ids.has(t.id));
  const id = `bundle-${first.id}`;
  return (
    <li
      className={cn(
        "bg-card",
        lateCount > 0 && !open && "border-l-4 border-l-[var(--bb-orange-deep)]",
      )}
    >
      <div className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-muted/30">
        {selectable && (
          <input
            type="checkbox"
            className="mt-1 size-4 shrink-0 accent-[var(--bb-blue)]"
            aria-label={`Select all ${ts.length}: ${item.title}`}
            checked={allSelected}
            onChange={() =>
              ts.forEach((t) => {
                if (sel!.ids.has(t.id) === allSelected) sel!.toggle(t.id);
              })
            }
          />
        )}
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="flex min-w-0 flex-1 items-start gap-3 text-left"
        >
          <span
            aria-hidden
            className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md bg-[var(--bb-blue)]/10 text-[var(--bb-blue)]"
          >
            <Layers className="size-3.5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-medium leading-snug">{item.title}</span>
            <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <Pill className="cc-tone-info">
                {ts.length} {unit}
              </Pill>
              {lateCount > 0 && (
                <Pill className="cc-tone-solid-bad font-bold">
                  {lateCount === ts.length ? "All" : lateCount} late
                  {worst < 0 ? ` · up to ${-worst === 1 ? "1 day" : `${-worst} days`}` : ""}
                </Pill>
              )}
              <span className="text-xs text-muted-foreground">
                {showPerson && (
                  <>
                    <span className="inline-flex items-center gap-1.5 align-middle">
                      <Avatar name={person?.name} size={18} />
                      {person?.name ?? "Unassigned"}
                    </span>{" "}
                    ·{" "}
                  </>
                )}
                {dates.join(" · ")} · {m.where(first)}
              </span>
            </span>
          </span>
          <span className="mt-0.5 flex shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground">
            <span className="hidden sm:inline">{open ? "Hide" : "Open"} each</span>
            <ChevronDown
              aria-hidden
              className={cn("size-4 transition-transform", open && "rotate-180")}
            />
          </span>
        </button>
      </div>
      {open && (
        <div id={id} className="border-t border-border bg-muted/20 pl-6">
          <TaskList
            tasks={ts}
            showPerson={showPerson}
            className="cc-card-list rounded-none border-0 border-l"
            compact
          />
        </div>
      )}
    </li>
  );
}
