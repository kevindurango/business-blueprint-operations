// Sequential steps under a main task: the admin's full view (order, owners, locks, evidence, timestamps and
// delays), the lock notice and evidence a team member sees on their own step, and the add-step form.
import { useState, type FormEvent } from "react";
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

/** Required evidence, what's been added, and the previous step's output. */
export function EvidenceBlock({ t, canUpdate }: { t: Task; canUpdate: boolean }) {
  const { m } = useCc();
  const run = useRun();
  const [adding, setAdding] = useState(false);
  const mine = m.evidenceOf(t.id);
  const fromBefore = m
    .prereqs(t)
    .map((p) => ({ p, ev: m.evidenceOf(p.id) }))
    .filter((x) => x.ev.length);
  if (!t.evidence && !mine.length && !fromBefore.length) return null;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const url = String(f.get("url") ?? "").trim();
    const note = String(f.get("note") ?? "").trim();
    void run(() => act.addEvidence(t.id, url, note), "Evidence added").then(
      (ok) => ok && setAdding(false),
    );
  };
  return (
    <div className="mt-4 rounded-xl border border-border p-3">
      {fromBefore.map(({ p, ev }) => (
        <div key={p.id} className="mb-3">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            From the previous step: {p.title} ({firstName(m.person(p.person_id)) || "unassigned"})
          </h4>
          <EvidenceList items={ev} />
        </div>
      ))}
      {(t.evidence || mine.length > 0) && (
        <>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Completion evidence
            {t.evidence && ` · required: ${EVIDENCE_LABEL[t.evidence]}`}
          </h4>
          {mine.length ? (
            <EvidenceList items={mine} />
          ) : (
            <p className="mt-1 text-sm text-[var(--bb-warn-ink)]">
              Add {t.evidence ? EVIDENCE_LABEL[t.evidence] : "evidence"} before marking this done.
            </p>
          )}
          {canUpdate && isOpen(t) && !m.isLocked(t) && (
            <div className="mt-2">
              {adding ? (
                <form className="space-y-2" onSubmit={submit}>
                  {t.evidence !== "note" && (
                    <input
                      name="url"
                      type="url"
                      placeholder="Link, e.g. https://docs.google.com/…"
                      className={fieldClass}
                      aria-label="Evidence link"
                      required={t.evidence === "link"}
                    />
                  )}
                  {t.evidence !== "link" && (
                    <Textarea
                      name="note"
                      rows={3}
                      maxLength={4000}
                      placeholder="Note (e.g. the final copy, or where to find it)"
                      aria-label="Evidence note"
                      required={t.evidence === "note"}
                    />
                  )}
                  <div className="flex gap-2">
                    <Button size="sm" type="submit">
                      Add evidence
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      type="button"
                      onClick={() => setAdding(false)}
                    >
                      Cancel
                    </Button>
                  </div>
                </form>
              ) : (
                <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
                  + Add {t.evidence ? EVIDENCE_LABEL[t.evidence] : "evidence"}
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function EvidenceList({ items }: { items: ReturnType<Model["evidenceOf"]> }) {
  return (
    <ul className="mt-1 space-y-1 text-sm">
      {items.map((e) => (
        <li key={e.id} className="rounded-lg bg-muted/50 p-2">
          {e.url && (
            <a
              href={e.url}
              target="_blank"
              rel="noreferrer noopener"
              className="break-all text-primary underline"
            >
              {e.url}
            </a>
          )}
          {e.note && <p className="whitespace-pre-wrap">{e.note}</p>}
          <p className="text-xs text-muted-foreground">
            {e.by_label} · {fmtTime(e.at)}
          </p>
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
            <option value="link">A link</option>
            <option value="note">A note</option>
            <option value="any">A link or a note</option>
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
                        onClick={() =>
                          void run(
                            () => act.removeStep(actor, s, m.data.deps),
                            `Removed step: ${s.title.slice(0, 60)}`,
                          )
                        }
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
          <option value="link">Needs a link</option>
          <option value="note">Needs a note</option>
          <option value="any">Needs a link or a note</option>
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
