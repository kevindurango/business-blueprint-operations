// Sequential steps under a main task: the admin's full view (order, owners, locks, evidence, timestamps and
// delays), the lock notice and evidence a team member sees on their own step, and the add-step form.
import { confirmAction } from "@/components/ConfirmHost";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { FileText, Link2, Paperclip } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { fmtDate, fmtTime, plural } from "@/lib/cc/dates";
import { firstName, isOpen, type Model } from "@/lib/cc/compute";
import * as act from "@/lib/cc/data";
import {
  EVIDENCE_LABEL,
  STATUS_LABEL,
  type EvidenceKind,
  type Task,
  type Gate,
} from "@/lib/cc/types";
import { Pill, fieldClass } from "./bits";
import { useCc, useRun } from "./context";
import { TaskList } from "./TaskRow";

/** Locked / Active / In progress / Blocked / Done, for a step. */
export function stepState(m: Model, t: Task): { label: string; cls: string } {
  if (t.status === "done") return { label: "Done", cls: "cc-tone-done" };
  if (m.isLocked(t)) return { label: "Locked · waiting", cls: "bg-slate-200 text-slate-700" };
  if (t.status === "blocked") return { label: "Blocked", cls: "cc-tone-bad" };
  if (t.status === "in_progress") return { label: "In progress", cls: "cc-tone-progress" };
  return { label: "Active · not started", cls: "cc-tone-warn" };
}

const days = (n: number) => plural(n, "day");

/** "Completed 3 days late (2 from waiting for the previous step, 1 its own)" and similar. */
export function timingText(m: Model, t: Task): string {
  const tm = m.stepTiming(t);
  const split =
    tm.activationDelay > 0 && tm.lateBy > 0
      ? ` (${days(Math.min(tm.lateBy, tm.activationDelay))} from waiting for the previous step${tm.ownDelay ? `, ${days(tm.ownDelay)} its own` : ""})`
      : "";
  if (t.status === "done")
    return tm.lateBy ? `Completed ${days(tm.lateBy)} late${split}` : "Completed on time";
  if (!t.due) return m.isLocked(t) ? "Waiting · no due date" : "No due date";
  if (tm.lateBy)
    return `Overdue ${days(tm.lateBy)}${m.isLocked(t) ? " · still waiting" : ""}${split}`;
  return m.isLocked(t) ? "Waiting · not yet due" : "On track";
}

// ---------------- What a step's owner sees ----------------

/** Shown on a locked step: what it's waiting for. Admins are told a change now is an override. */
export function LockNotice({ t }: { t: Task }) {
  const { m, actor } = useCc();
  const waiting = m.waitingFor(t);
  const gates = m.pendingGates(t);
  if (!waiting.length && !gates.length) return null;
  return (
    <div className="mb-3 space-y-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-2 text-sm text-slate-700 dark:bg-slate-900/40 dark:text-slate-300">
      {waiting.length > 0 && (
        <p>
          🔒 Waiting for a previous step:{" "}
          {waiting
            .map((p) => `${p.title} (${firstName(m.person(p.person_id)) || "unassigned"})`)
            .join("; ")}
          . It becomes active automatically when that's done.
        </p>
      )}
      {gates.length > 0 && (
        <div>
          <p>
            🔒 Waiting for the other team to confirm. It unlocks when{" "}
            {gates.length === 1 ? "this is" : "these are"} confirmed:
          </p>
          <GateList gates={gates} projectId={t.project_id} />
        </div>
      )}
      {actor.isAdmin && (
        <p className="text-xs">Changing its status now is recorded as an admin override.</p>
      )}
    </div>
  );
}

/** Can this person confirm gates on the project? Admins, and the project's lead (the event owner). */
export function useCanConfirmGates(projectId: string | null) {
  const { m, actor } = useCc();
  const pr = m.project(projectId);
  return actor.isAdmin || (!!pr && !!pr.lead_id && pr.lead_id === m.data.myPersonId);
}

/** Gates with their status, and Confirm / Undo for admins and the project lead. */
export function GateList({ gates, projectId }: { gates: Gate[]; projectId: string | null }) {
  const run = useRun();
  const canConfirm = useCanConfirmGates(projectId);
  return (
    <ul className="mt-1 space-y-1">
      {gates.map((g) => (
        <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>
            <Pill
              className={
                g.status === "confirmed" ? "cc-tone-done" : "bg-muted text-muted-foreground"
              }
            >
              {g.status === "confirmed" ? "Confirmed" : "Pending"}
            </Pill>{" "}
            <span className="font-medium">{g.name}</span>
            {g.status === "confirmed" && g.confirmed_at && (
              <span className="text-xs text-muted-foreground">
                {" "}
                · by {g.confirmed_by} · {fmtTime(g.confirmed_at)}
              </span>
            )}
          </span>
          {canConfirm &&
            (g.status === "confirmed" ? (
              <Button
                size="sm"
                variant="ghost"
                className="h-8"
                onClick={() => void run(() => act.setGate(g.id, false), "Back to pending")}
              >
                Undo
              </Button>
            ) : (
              <Button
                size="sm"
                className="h-8"
                onClick={() =>
                  void run(() => act.setGate(g.id, true), `Confirmed: ${g.name.slice(0, 60)}`)
                }
              >
                Confirm
              </Button>
            ))}
        </li>
      ))}
    </ul>
  );
}

/** Work & references: links, notes and files the assignee adds as a record of the work, the required
 *  evidence on workflow steps, and what the previous step left. */
export function EvidenceBlock({
  t,
  canUpdate,
  autoAdd = 0,
}: {
  t: Task;
  canUpdate: boolean;
  /** Changes (counts up) to open the add form, e.g. right after the task is marked done. */
  autoAdd?: number;
}) {
  const { m } = useCc();
  const run = useRun();
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!autoAdd) return;
    setAdding(true);
    box.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [autoAdd]);
  const mine = m.evidenceOf(t.id);
  const fromBefore = m
    .prereqs(t)
    .map((p) => ({ p, ev: m.evidenceOf(p.id) }))
    .filter((x) => x.ev.length);
  const canAdd = canUpdate && !m.isLocked(t);
  if (!t.evidence && !mine.length && !fromBefore.length && !canAdd) return null;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const url = String(f.get("url") ?? "").trim();
    const note = String(f.get("note") ?? "").trim();
    const file =
      f.get("file") instanceof File && (f.get("file") as File).size
        ? (f.get("file") as File)
        : null;
    if (!url && !note && !file)
      return void run(() => Promise.reject(new Error("Add a link, a file or a note.")));
    setBusy(true);
    void run(() => act.addWorkRef(t.id, { url, note, file }), "Reference added").then((ok) => {
      setBusy(false);
      if (ok) {
        form.reset();
        setAdding(false);
      }
    });
  };
  return (
    <div ref={box} className="mt-4 scroll-mt-24 rounded-xl border border-border p-3">
      {fromBefore.map(({ p, ev }) => (
        <div key={p.id} className="mb-3">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            From the previous step: {p.title} ({firstName(m.person(p.person_id)) || "unassigned"})
          </h4>
          <EvidenceList items={ev} canUpdate={false} />
        </div>
      ))}
      <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        <Paperclip className="size-3.5" />
        Work & references
        {t.evidence && ` · required: ${EVIDENCE_LABEL[t.evidence]}`}
      </h4>
      {mine.length ? (
        <EvidenceList items={mine} canUpdate={canUpdate} />
      ) : t.evidence && isOpen(t) ? (
        <p className="mt-1 text-sm text-[var(--bb-warn-ink)]">
          Add {EVIDENCE_LABEL[t.evidence]} before marking this done.
        </p>
      ) : (
        <p className="mt-1 text-sm text-muted-foreground">
          {canAdd
            ? "Attach what you produced: a link (Google Doc, Canva, page), a file, or a short note on what was done."
            : "Nothing attached."}
        </p>
      )}
      {canAdd && (
        <div className="mt-2">
          {adding ? (
            <form className="space-y-2" onSubmit={submit}>
              <input
                name="url"
                type="url"
                placeholder="Link, e.g. https://docs.google.com/…"
                className={fieldClass}
                aria-label="Link"
              />
              <label className="block text-xs text-muted-foreground">
                File (up to {act.MAX_FILE_MB} MB)
                <input
                  name="file"
                  type="file"
                  className="mt-1 block w-full text-sm text-foreground file:mr-3 file:rounded-full file:border-0 file:bg-muted file:px-3 file:py-1.5 file:text-sm file:font-semibold"
                  aria-label="File"
                />
              </label>
              <Textarea
                name="note"
                rows={3}
                maxLength={4000}
                placeholder="Note: what was done, where to find it, anything the next person should know"
                aria-label="Note"
              />
              <div className="flex gap-2">
                <Button size="sm" type="submit" disabled={busy}>
                  {busy ? "Adding…" : "Add reference"}
                </Button>
                <Button size="sm" variant="ghost" type="button" onClick={() => setAdding(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
              + Add a link, file or note
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

const fmtSize = (b: number | null | undefined) =>
  !b
    ? ""
    : b < 1024 * 1024
      ? `${Math.max(1, Math.round(b / 1024))} KB`
      : `${(b / 1024 / 1024).toFixed(1)} MB`;

function EvidenceList({
  items,
  canUpdate,
}: {
  items: ReturnType<Model["evidenceOf"]>;
  canUpdate: boolean;
}) {
  const { actor } = useCc();
  const { user } = useAuth();
  const run = useRun();
  return (
    <ul className="mt-1 space-y-1 text-sm">
      {items.map((e) => (
        <li key={e.id} className="group/ref relative rounded-lg bg-muted/50 p-2 pr-16">
          {e.url && (
            <a
              href={e.url}
              target="_blank"
              rel="noreferrer noopener"
              className="flex items-center gap-1.5 break-all text-primary underline"
            >
              <Link2 className="size-3.5 shrink-0" />
              {e.url}
            </a>
          )}
          {e.file_path && (
            <button
              type="button"
              onClick={() => void run(() => act.openWorkFile(e.file_path!))}
              className="flex items-center gap-1.5 text-left text-primary"
            >
              <FileText className="size-3.5 shrink-0" />
              <span className="break-all underline">{e.file_name || "File"}</span>
              {e.file_size ? (
                <span className="text-xs text-muted-foreground">({fmtSize(e.file_size)})</span>
              ) : null}
            </button>
          )}
          {e.note && <p className="whitespace-pre-wrap">{e.note}</p>}
          <p className="text-xs text-muted-foreground">
            {e.by_label} · {fmtTime(e.at)}
          </p>
          {(actor.isAdmin || (canUpdate && !!user && e.by_user === user.id)) && (
            <button
              type="button"
              aria-label="Remove reference"
              title="Remove this reference"
              className="absolute right-2 top-2 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-background hover:text-[var(--bb-bad-ink)]"
              onClick={async () => {
                if (
                  await confirmAction({
                    title: "Remove this reference?",
                    confirm: "Remove",
                    destructive: true,
                  })
                )
                  void run(() => act.removeWorkRef(e.id), "Reference removed");
              }}
            >
              Remove
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

// ---------------- Admin: one step's timeline and settings ----------------

export function StepAdmin({ t }: { t: Task }) {
  const { m, actor } = useCc();
  const run = useRun();
  const main = m.mainOf(t);
  if (!main) return null;
  const steps = m.stepsOf(main.id);
  const others = steps.filter((s) => s.id !== t.id);
  const current = m.prereqs(t).map((p) => p.id);
  const tm = m.stepTiming(t);
  const cause = m.delayCause(t);
  const names = new Map(steps.map((s) => [s.id, s.title]));
  return (
    <div className="mt-4 rounded-xl border border-border p-3 text-sm">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Step {steps.findIndex((s) => s.id === t.id) + 1} of {steps.length} · {main.title}
      </h4>
      <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
        <dt className="text-muted-foreground">Became active</dt>
        <dd>
          {t.activated_at ? fmtTime(t.activated_at) : m.isLocked(t) ? "Not yet (locked)" : "—"}
          {tm.plannedStart && ` · planned from ${fmtDate(tm.plannedStart)}`}
          {tm.activationDelay > 0 && ` · ${days(tm.activationDelay)} later than planned`}
          {tm.waited !== null && tm.waited > 0 && ` · waited ${days(tm.waited)}`}
        </dd>
        <dt className="text-muted-foreground">Work started</dt>
        <dd>{t.started_at ? fmtTime(t.started_at) : "Not recorded"}</dd>
        <dt className="text-muted-foreground">Completed</dt>
        <dd>{t.completed_at ? fmtTime(t.completed_at) : "Not yet"}</dd>
        <dt className="text-muted-foreground">Timing</dt>
        <dd>
          {timingText(m, t)}
          {cause &&
            cause.id !== t.id &&
            ` · delay caused by "${cause.title}" (${firstName(m.person(cause.person_id)) || "unassigned"})`}
        </dd>
      </dl>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`ev-${t.id}`} className="mb-1 block text-xs text-muted-foreground">
            Evidence needed to finish
          </label>
          <select
            id={`ev-${t.id}`}
            className={fieldClass}
            value={t.evidence ?? ""}
            onChange={(e) => {
              const v = (e.target.value || null) as EvidenceKind | null;
              void run(() =>
                act.updateTask(
                  actor,
                  t.id,
                  { evidence: v },
                  v ? `Evidence required: ${EVIDENCE_LABEL[v]}` : "Evidence no longer required",
                ),
              );
            }}
          >
            <option value="">None</option>
            <option value="link">A link or a file</option>
            <option value="note">A note</option>
            <option value="any">A link, file or note</option>
          </select>
        </div>
        <fieldset>
          <legend className="mb-1 text-xs text-muted-foreground">
            Waits for (must be done first)
          </legend>
          {others.length ? (
            <div className="space-y-1">
              {others.map((s) => (
                <label key={s.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={current.includes(s.id)}
                    onChange={(e) => {
                      const next = e.target.checked
                        ? [...current, s.id]
                        : current.filter((x) => x !== s.id);
                      void run(() => act.setStepDeps(actor, t, next, current, names));
                    }}
                  />
                  <span>
                    {steps.indexOf(s) + 1}. {s.title}
                  </span>
                </label>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">No other steps yet.</p>
          )}
        </fieldset>
      </div>
    </div>
  );
}

// ---------------- Admin: the whole sequence under a main task ----------------

export function SequencePanel({ t }: { t: Task }) {
  const { m, actor } = useCc();
  const run = useRun();
  const [adding, setAdding] = useState(false);
  const steps = m.stepsOf(t.id);
  const done = steps.filter((s) => s.status === "done").length;
  // Delay causes: the steps late on their own account, and the later steps they held up.
  const causes = new Map<string, { cause: Task; affected: Task[] }>();
  for (const s of steps) {
    const c = m.delayCause(s);
    if (!c) continue;
    const entry = causes.get(c.id) ?? { cause: c, affected: [] };
    if (c.id !== s.id) entry.affected.push(s);
    causes.set(c.id, entry);
  }
  return (
    <div className="mt-4 rounded-xl border border-primary/30 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Steps {steps.length ? `· ${done} of ${steps.length} done` : ""}
        </h4>
        {!adding && (
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            {steps.length ? "+ Add step" : "Break into steps"}
          </Button>
        )}
      </div>
      {!steps.length && !adding && (
        <p className="mt-1 text-xs text-muted-foreground">
          Split this task into steps for different people, done in order. Each person sees only
          their own step, as a normal task.
        </p>
      )}
      {[...causes.values()].map(({ cause, affected }) => {
        const tm = m.stepTiming(cause);
        return (
          <p
            key={cause.id}
            className="mt-2 rounded-lg bg-red-50 p-2 text-sm text-red-900 dark:bg-red-950/40 dark:text-red-200"
          >
            Delay caused by step {steps.indexOf(cause) + 1} "{cause.title}" (
            {m.person(cause.person_id)?.name ?? "unassigned"}):{" "}
            {cause.status === "done"
              ? `completed ${days(tm.lateBy)} late`
              : `${days(tm.lateBy)} overdue and not done`}
            .
            {affected.length > 0 &&
              ` Held up: ${affected
                .map((a) => {
                  const at = m.stepTiming(a);
                  return `"${a.title}" (${a.activated_at ? `available ${fmtTime(a.activated_at)}, ${days(at.activationDelay)} late` : "still waiting"})`;
                })
                .join("; ")}.`}
          </p>
        );
      })}
      {steps.length > 0 && (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-xs">
            <thead className="text-muted-foreground">
              <tr>
                {[
                  "#",
                  "Step",
                  "Owner",
                  "Status",
                  "Evidence",
                  "Original due",
                  "Active",
                  "Started",
                  "Completed",
                  "Timing",
                  "",
                ].map((h) => (
                  <th key={h} className="px-2 py-1 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {steps.map((s, i) => {
                const st = stepState(m, s);
                const ev = m.evidenceOf(s.id);
                return (
                  <tr key={s.id} className={cn(m.isLocked(s) && "text-muted-foreground")}>
                    <td className="px-2 py-1.5">{i + 1}</td>
                    <td className="px-2 py-1.5 font-medium">
                      {s.title}
                      {m.prereqs(s).length > 0 && (
                        <div className="font-normal text-muted-foreground">
                          after{" "}
                          {m
                            .prereqs(s)
                            .map((p) => steps.indexOf(p) + 1)
                            .filter((n) => n > 0)
                            .join(", ")}
                        </div>
                      )}
                    </td>
                    <td className="px-2 py-1.5">{m.person(s.person_id)?.name ?? "Unassigned"}</td>
                    <td className="px-2 py-1.5">
                      <Pill className={st.cls}>{st.label}</Pill>
                    </td>
                    <td className="px-2 py-1.5">
                      {s.evidence
                        ? m.hasEvidence(s)
                          ? "✓ Added"
                          : `Needs ${EVIDENCE_LABEL[s.evidence]}`
                        : ev.length
                          ? "✓ Added"
                          : "—"}
                    </td>
                    <td className="px-2 py-1.5">{fmtDate(s.original_due ?? s.due) || "—"}</td>
                    <td className="px-2 py-1.5">
                      {s.activated_at ? fmtTime(s.activated_at) : "—"}
                    </td>
                    <td className="px-2 py-1.5">{s.started_at ? fmtTime(s.started_at) : "—"}</td>
                    <td className="px-2 py-1.5">
                      {s.completed_at ? fmtTime(s.completed_at) : "—"}
                    </td>
                    <td
                      className={cn(
                        "px-2 py-1.5",
                        m.stepTiming(s).lateBy > 0 && "text-[var(--bb-bad-ink)]",
                      )}
                    >
                      {timingText(m, s)}
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 px-2"
                        aria-label={`Move ${s.title} up`}
                        disabled={i === 0}
                        onClick={() =>
                          void run(() => act.moveStep(actor, steps, m.data.deps, s, -1))
                        }
                      >
                        ↑
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 px-2"
                        aria-label={`Move ${s.title} down`}
                        disabled={i === steps.length - 1}
                        onClick={() =>
                          void run(() => act.moveStep(actor, steps, m.data.deps, s, 1))
                        }
                      >
                        ↓
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-8 px-2 text-muted-foreground"
                        aria-label={`Remove ${s.title}`}
                        onClick={async () => {
                          if (
                            await confirmAction({
                              title: `Remove the step "${s.title.slice(0, 60)}"?`,
                              description:
                                "Its task is removed too. Steps that waited for it will wait for the steps before it instead.",
                              confirm: "Remove step",
                              destructive: true,
                            })
                          )
                            void run(
                              () => act.removeStep(actor, s, m.data.deps),
                              `Removed step: ${s.title.slice(0, 60)}`,
                            );
                        }}
                      >
                        Remove
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {adding && <AddStepForm main={t} onDone={() => setAdding(false)} />}
      {steps.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-xs font-semibold text-muted-foreground">
            Open a step to change its owner, prerequisites, evidence or status
          </summary>
          <div className="mt-2">
            <TaskList tasks={steps} showPerson />
          </div>
        </details>
      )}
    </div>
  );
}

function AddStepForm({ main, onDone }: { main: Task; onDone: () => void }) {
  const { m } = useCc();
  const run = useRun();
  const steps = m.stepsOf(main.id);
  const last = steps[steps.length - 1];
  const [after, setAfter] = useState<string[]>(last ? [last.id] : []);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const title = String(f.get("title") ?? "").trim();
    if (!title) return;
    void run(
      () =>
        act.addStep(main.id, {
          title,
          description: String(f.get("description") ?? "").trim(),
          person_id: String(f.get("person") ?? "") || null,
          due: String(f.get("due") ?? "") || null,
          evidence: (String(f.get("evidence") ?? "") || null) as EvidenceKind | null,
          after,
        }),
      `Step added: ${title.slice(0, 60)}`,
    ).then((ok) => ok && onDone());
  };
  return (
    <form className="mt-3 space-y-2 rounded-lg border border-border p-3" onSubmit={submit}>
      <p className="text-sm font-medium">New step {steps.length + 1}</p>
      <input
        name="title"
        required
        maxLength={300}
        placeholder="What needs doing, e.g. Write promotional email copy"
        className={fieldClass}
        aria-label="Step title"
        autoFocus
      />
      <Textarea
        name="description"
        rows={2}
        maxLength={4000}
        placeholder="Details (optional)"
        aria-label="Step details"
      />
      <div className="grid gap-2 sm:grid-cols-3">
        <select name="person" className={fieldClass} aria-label="Step owner" defaultValue="">
          <option value="">Unassigned</option>
          {m.people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <input name="due" type="date" className={fieldClass} aria-label="Step due date" />
        <select name="evidence" className={fieldClass} aria-label="Evidence needed" defaultValue="">
          <option value="">No evidence needed</option>
          <option value="link">Needs a link or a file</option>
          <option value="note">Needs a note</option>
          <option value="any">Needs a link, file or note</option>
        </select>
      </div>
      {steps.length > 0 && (
        <fieldset className="text-sm">
          <legend className="mb-1 text-xs text-muted-foreground">
            Waits for (stays locked until these are done)
          </legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {steps.map((s, i) => (
              <label key={s.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={after.includes(s.id)}
                  onChange={(e) =>
                    setAfter((x) => (e.target.checked ? [...x, s.id] : x.filter((y) => y !== s.id)))
                  }
                />
                {i + 1}. {s.title} ({STATUS_LABEL[s.status]})
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="flex gap-2">
        <Button size="sm" type="submit">
          Add step
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
