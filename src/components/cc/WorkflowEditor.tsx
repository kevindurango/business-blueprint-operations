// Events & workflows › Workflows: see, edit, copy, link and remove event workflows (admins).
// A workflow is only read when a new project is approved, so edits never change projects that already exist.

import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { plural } from "@/lib/cc/dates";
import * as ev from "@/lib/cc/event-actions";
import {
  AUTO_TIERS,
  EVENTS_QUERY_KEY,
  autoApproved,
  srcLabel,
  tierOf,
  type EventData,
  type WfStage,
  type WfStep,
  type WhenRule,
  type Workflow,
} from "@/lib/cc/events";
import { Card, Empty, Label, Pill, compactFieldClass, fieldClass } from "./bits";
import { useCc, useRun } from "./context";

/* ---------- Timing rules, in words ---------- */

const KINDS: [WhenRule["k"], string, boolean][] = [
  ["before", "days before the event", true],
  ["day", "on the event day", false],
  ["after", "days after the event", true],
  ["first", "days before the first session / tour day", true],
  ["month1", "1st of the month", false],
  ["prev26", "26th of the month before", false],
  ["q4prev", "Q4 of the year before (date set by an admin)", false],
  ["tbc", "date set by an admin", false],
];
const needsDays = (k: WhenRule["k"]) => KINDS.find(([id]) => id === k)?.[2] ?? false;

/** The short rule text shown on tasks ("60 days out", "day after", …). */
export function ruleText(w: WhenRule): string {
  const d = w.d ?? 0;
  switch (w.k) {
    case "before":
      return d ? `${d} days out` : "on the day";
    case "day":
      return "on the day";
    case "after":
      return d === 1 ? "day after" : d ? `${d} days after` : "on the day";
    case "first":
      return `${d} days before the first session`;
    case "month1":
      return "1st of the month";
    case "prev26":
      return "26th of the month before";
    case "q4prev":
      return "Q4 of the year before";
    default:
      return "date to set";
  }
}

/* ---------- Draft state ---------- */

interface Draft {
  wf: Workflow;
  /** step id → role id ("" = unassigned) */
  roles: Record<string, string>;
}

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const newStepId = (wfId: string) =>
  `${wfId.slice(0, 3).toUpperCase()}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36) || "workflow";

function useWorkflowRun() {
  const run = useRun();
  const qc = useQueryClient();
  return (fn: () => Promise<unknown>, success?: string) =>
    run(fn, success).then(async (ok) => {
      await qc.invalidateQueries({ queryKey: EVENTS_QUERY_KEY });
      await qc.invalidateQueries({ queryKey: ["cc-workflow-history"] });
      return ok;
    });
}

/* ---------- Page ---------- */

export function WorkflowsPage({ data }: { data: EventData }) {
  const ref = data.ref!;
  const ids = useMemo(
    () => Object.keys(ref.WF).sort((a, b) => ref.WF[a].label.localeCompare(ref.WF[b].label)),
    [ref.WF],
  );
  const [selected, setSelected] = useState<string>(ids[0] ?? "");
  const [creating, setCreating] = useState(false);
  const [dirty, setDirty] = useState(false);
  const pick = (id: string) => {
    if (id === selected) return;
    if (
      dirty &&
      !window.confirm("You have unsaved changes to this workflow. Leave without saving?")
    )
      return;
    setDirty(false);
    setCreating(false);
    setSelected(id);
  };
  const usedBy = (id: string) => ref.ETYPES.filter((e) => e.wf === id);

  return (
    <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)] [&>*]:min-w-0">
      <nav aria-label="Workflows" className="lg:sticky lg:top-4 lg:self-start">
        <div className="rounded-2xl bg-card p-2 shadow-[0_10px_30px_rgba(0,37,76,0.08)]">
          <ul className="space-y-0.5">
            {ids.map((id) => {
              const wf = ref.WF[id];
              const n = wf.stages.reduce((a, s) => a + s.steps.length, 0);
              const users = usedBy(id);
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => pick(id)}
                    aria-current={selected === id && !creating ? "page" : undefined}
                    className={cn(
                      "w-full rounded-lg px-3 py-2 text-left transition-colors",
                      selected === id && !creating ? "bg-[#E8F3FB]" : "hover:bg-muted",
                    )}
                  >
                    <div className="text-sm font-medium">{wf.label}</div>
                    <div className="text-xs text-muted-foreground">
                      {plural(n, "step")} ·{" "}
                      {users.length
                        ? users.map((u) => u.label).join(", ")
                        : "not used by any event type"}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
          <Button
            size="sm"
            variant="outline"
            className="mt-2 w-full"
            onClick={() => {
              if (dirty && !window.confirm("You have unsaved changes. Leave without saving?"))
                return;
              setDirty(false);
              setCreating(true);
            }}
          >
            <Plus className="size-4" /> New workflow
          </Button>
        </div>
      </nav>
      <div>
        {creating ? (
          <NewWorkflow
            data={data}
            onCreated={(id) => {
              setCreating(false);
              setSelected(id);
            }}
            onCancel={() => setCreating(false)}
          />
        ) : selected && ref.WF[selected] ? (
          <Editor
            key={`${selected}-${ref.WF[selected].rev ?? 0}`}
            data={data}
            id={selected}
            onDirty={setDirty}
            onDeleted={() => setSelected(ids.find((x) => x !== selected) ?? "")}
          />
        ) : (
          <Empty>Choose a workflow.</Empty>
        )}
      </div>
    </div>
  );
}

/* ---------- New workflow ---------- */

function NewWorkflow({
  data,
  onCreated,
  onCancel,
}: {
  data: EventData;
  onCreated: (id: string) => void;
  onCancel: () => void;
}) {
  const ref = data.ref!;
  const run = useWorkflowRun();
  const [name, setName] = useState("");
  const [from, setFrom] = useState("");
  return (
    <Card>
      <h2 className="font-display text-xl font-semibold">New workflow</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Start from an existing workflow (its steps, timings and roles are copied) or from a blank
        one. Link it to an event type once it's created.
      </p>
      <form
        className="mt-4 grid gap-3 md:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return toast.error("Give the workflow a name");
          let id = slug(name);
          for (let i = 2; ref.WF[id]; i++) id = `${slug(name).slice(0, 33)}-${i}`;
          const base: Workflow = from
            ? { ...clone(ref.WF[from]), label: name.trim(), type: id, rev: undefined }
            : {
                label: name.trim(),
                type: id,
                stages: [
                  {
                    name: "Before the event",
                    steps: [
                      { id: newStepId(id), t: "First step", txt: "on the day", when: { k: "day" } },
                    ],
                  },
                ],
              };
          void run(
            () =>
              ev.saveWorkflow(
                id,
                base,
                null,
                from ? `Copied from ${ref.WF[from].label}` : "Created",
                from || undefined,
              ),
            "Workflow created",
          ).then((ok) => ok && onCreated(id));
        }}
      >
        <div>
          <Label htmlFor="nw-name">Name</Label>
          <input
            id="nw-name"
            className={fieldClass}
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="nw-from">Start from</Label>
          <select
            id="nw-from"
            className={fieldClass}
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          >
            <option value="">A blank workflow</option>
            {Object.entries(ref.WF)
              .sort((a, b) => a[1].label.localeCompare(b[1].label))
              .map(([id, wf]) => (
                <option key={id} value={id}>
                  A copy of {wf.label}
                </option>
              ))}
          </select>
        </div>
        <div className="flex gap-2 md:col-span-2">
          <Button type="submit" size="sm">
            Create
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}

/* ---------- Automatic tasks ---------- */

/** Approve a workflow (its current version) for automatic tasks: small and medium events then get their tasks as
 *  soon as they're in the calendar. Saving a change to the workflow means approving it again. */
function AutoTasks({ data, id }: { data: EventData; id: string }) {
  const ref = data.ref!;
  const wf = ref.WF[id];
  const run = useWorkflowRun();
  const types = ref.ETYPES.filter((e) => e.wf === id);
  const tiers = types.map((e) => tierOf(ref, data.settings, e.id));
  const eligible = types.length > 0 && tiers.every((t) => !!t && AUTO_TIERS.includes(t));
  const on = autoApproved(wf);
  const stale = !!wf.auto && !on;
  return (
    <Card>
      <h3 className="font-semibold">Automatic tasks</h3>
      {!eligible ? (
        <p className="mt-1 text-sm text-muted-foreground">
          {types.length
            ? "Only workflows for small and medium events can create tasks automatically. Events using this one wait for review."
            : "No event type uses this workflow yet."}
        </p>
      ) : (
        <>
          <p className="mt-1 text-sm text-muted-foreground">
            {on
              ? `Approved ${wf.auto!.at ? new Date(wf.auto!.at).toLocaleDateString("en-AU") : ""} by ${wf.auto!.by}. Every ${types.map((t) => t.label).join(" / ")} event gets its tasks as soon as it's in the calendar; each task reaches its owner's list 7 days before it's due.`
              : stale
                ? "This workflow changed since it was approved for automatic tasks. Events wait for review until it's approved again."
                : "Events using this workflow wait for review. Approve it once to create their tasks automatically from now on."}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {on ? (
              <Pill className="cc-tone-done">Approved for automatic tasks</Pill>
            ) : stale ? (
              <Pill className="cc-tone-warn">Changed since approval</Pill>
            ) : null}
            <Button
              size="sm"
              variant={on ? "outline" : "default"}
              onClick={() =>
                void run(
                  () => ev.setWorkflowAuto(id, !on),
                  on ? "Automatic tasks turned off" : "Approved for automatic tasks",
                )
              }
            >
              {on
                ? "Turn off automatic tasks"
                : stale
                  ? "Approve again"
                  : "Approve for automatic tasks"}
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}

/* ---------- Editor ---------- */

function Editor({
  data,
  id,
  onDirty,
  onDeleted,
}: {
  data: EventData;
  id: string;
  onDirty: (d: boolean) => void;
  onDeleted: () => void;
}) {
  const ref = data.ref!;
  const { m } = useCc();
  const run = useWorkflowRun();
  const saved = ref.WF[id];
  const savedRoles = useMemo(() => {
    const out: Record<string, string> = {};
    for (const s of saved.stages)
      for (const st of s.steps)
        out[st.id] =
          data.stepRoles.find((x) => x.workflow === id && x.step_id === st.id)?.role_id ?? "";
    return out;
  }, [saved, data.stepRoles, id]);
  const [draft, setDraft] = useState<Draft>(() => ({ wf: clone(saved), roles: { ...savedRoles } }));
  const [summary, setSummary] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  // The automatic-tasks approval is set on its own (not by saving), so it doesn't count as an edit.
  const noAuto = (w: Workflow) => JSON.stringify({ ...w, auto: undefined });
  const dirty =
    noAuto(draft.wf) !== noAuto(saved) ||
    JSON.stringify(draft.roles) !== JSON.stringify(savedRoles);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);

  const wf = draft.wf;
  const update = (fn: (w: Workflow, roles: Record<string, string>) => void) =>
    setDraft((d) => {
      const next = clone(d);
      fn(next.wf, next.roles);
      return next;
    });
  const allSteps = wf.stages.flatMap((s) => s.steps);
  const stepLabel = (sid: string) => allSteps.find((x) => x.id === sid)?.t ?? sid;
  const activeRoles = data.roles.filter((r) => r.active);
  const usedBy = ref.ETYPES.filter((e) => e.wf === id);
  const totalSteps = allSteps.length;
  const unassigned = allSteps.filter((s) => !draft.roles[s.id]).length;

  const save = () => {
    // Keep each step's rule text in step with its timing.
    const out = clone(wf);
    for (const s of out.stages) for (const st of s.steps) st.txt = ruleText(st.when);
    out.notes = (out.notes ?? []).map((n) => n.trim()).filter(Boolean);
    void run(
      () =>
        ev.saveWorkflow(
          id,
          out,
          saved.rev ?? 0,
          summary.trim() || "Edited",
          undefined,
          draft.roles,
        ),
      "Workflow saved. New projects from it use this version.",
    ).then((ok) => ok && setSummary(""));
  };

  return (
    <div className="space-y-5 pb-24">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <Label htmlFor="wf-label">Workflow name</Label>
            <input
              id="wf-label"
              className={cn(fieldClass, "font-display text-lg font-semibold")}
              value={wf.label}
              maxLength={80}
              onChange={(e) => update((w) => void (w.label = e.target.value))}
            />
          </div>
          <div className="flex shrink-0 flex-wrap gap-1.5 pt-5 text-xs">
            <Pill className="bg-muted">{plural(totalSteps, "step")}</Pill>
            <Pill className={unassigned ? "cc-tone-warn" : "bg-muted"}>
              {unassigned ? `${unassigned} without a role` : "every step has a role"}
            </Pill>
          </div>
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div>
            <Label>How events become projects</Label>
            <select
              className={fieldClass}
              aria-label="How events become projects"
              value={wf.monthly ? "monthly" : wf.group === "tour" ? "tour" : "each"}
              onChange={(e) =>
                update((w) => {
                  w.monthly = e.target.value === "monthly" || undefined;
                  w.group = e.target.value === "tour" ? "tour" : undefined;
                  if (!w.monthly)
                    for (const s of w.stages) if (s.scope === "month") s.scope = undefined;
                })
              }
            >
              <option value="each">One project per event</option>
              <option value="monthly">One project per month (all that month's sessions)</option>
              <option value="tour">One project per tour (events a few days apart)</option>
            </select>
          </div>
          <div>
            <Label htmlFor="wf-notes">Notes (one per line, shown when reviewing an event)</Label>
            <Textarea
              id="wf-notes"
              rows={2}
              value={(wf.notes ?? []).join("\n")}
              onChange={(e) => update((w) => void (w.notes = e.target.value.split("\n")))}
            />
          </div>
        </div>
        <UsedBy data={data} id={id} />
      </Card>

      {wf.stages.map((stage, si) => (
        <StageCard
          key={si}
          wf={wf}
          stage={stage}
          index={si}
          last={si === wf.stages.length - 1}
          roles={draft.roles}
          activeRoles={activeRoles}
          stepLabel={stepLabel}
          allSteps={allSteps}
          open={open}
          setOpen={setOpen}
          personOf={(rid) => {
            const r = data.roles.find((x) => x.id === rid);
            return r
              ? ((m.person(r.person_id) ?? m.person(r.backup_person_id))?.name ?? null)
              : null;
          }}
          srcText={(src) => srcLabel(ref, src)}
          update={update}
          wfId={id}
        />
      ))}
      <Button
        size="sm"
        variant="outline"
        onClick={() => update((w) => void w.stages.push({ name: "New stage", steps: [] }))}
      >
        <Plus className="size-4" /> Add a stage
      </Button>

      <Gates wf={wf} update={update} />

      <AutoTasks data={data} id={id} />

      <History id={id} />

      {!usedBy.length && (
        <Card>
          <h3 className="font-semibold">Remove this workflow</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            No event type uses it. Removing it can be undone from its history.
          </p>
          <Button
            size="sm"
            variant="outline"
            className="mt-3"
            onClick={() => {
              if (!window.confirm(`Remove the ${saved.label} workflow?`)) return;
              void run(() => ev.deleteWorkflow(id, saved.rev ?? 0), "Workflow removed").then(
                (ok) => ok && onDeleted(),
              );
            }}
          >
            <Trash2 className="size-4" /> Remove workflow
          </Button>
        </Card>
      )}

      {/* Save bar */}
      <div
        className={cn(
          "sticky bottom-3 z-30 flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card/95 p-3 shadow-[0_10px_30px_rgba(0,37,76,0.15)] backdrop-blur",
          !dirty && "opacity-90",
        )}
      >
        <span
          className={cn(
            "text-sm font-medium",
            dirty ? "text-[var(--bb-warn-ink)]" : "text-muted-foreground",
          )}
        >
          {dirty ? "Unsaved changes" : "All changes saved"}
        </span>
        <input
          aria-label="What changed (optional)"
          placeholder="What changed? (optional, kept in the history)"
          className={cn(compactFieldClass, "min-w-0 flex-1 basis-56")}
          value={summary}
          maxLength={200}
          onChange={(e) => setSummary(e.target.value)}
        />
        <Button
          size="sm"
          variant="ghost"
          disabled={!dirty}
          onClick={() => setDraft({ wf: clone(saved), roles: { ...savedRoles } })}
        >
          Discard
        </Button>
        <Button size="sm" disabled={!dirty} onClick={save}>
          Save workflow
        </Button>
      </div>
    </div>
  );
}

/* ---------- Which event types use it ---------- */

function UsedBy({ data, id }: { data: EventData; id: string }) {
  const ref = data.ref!;
  const run = useWorkflowRun();
  const [adding, setAdding] = useState("");
  const users = ref.ETYPES.filter((e) => e.wf === id);
  const others = ref.ETYPES.filter((e) => e.wf !== id).sort((a, b) =>
    a.label.localeCompare(b.label),
  );
  return (
    <div className="mt-4">
      <Label>Used by these event types</Label>
      <div className="flex flex-wrap items-center gap-1.5">
        {users.map((e) => (
          <span
            key={e.id}
            className="inline-flex items-center gap-1 rounded-full bg-[#E8F3FB] py-0.5 pl-3 pr-1 text-sm text-[#00254c]"
          >
            {e.label}
            <button
              type="button"
              aria-label={`Stop using this workflow for ${e.label}`}
              className="grid size-5 place-items-center rounded-full hover:bg-white"
              onClick={() => {
                if (
                  !window.confirm(`${e.label} events will no longer offer this workflow. Continue?`)
                )
                  return;
                void run(
                  () => ev.setTypeWorkflow(e.id, null),
                  `${e.label} no longer uses this workflow`,
                );
              }}
            >
              ×
            </button>
          </span>
        ))}
        {!users.length && <span className="text-sm text-muted-foreground">None yet.</span>}
        <select
          aria-label="Add an event type"
          className={compactFieldClass}
          value={adding}
          onChange={(e) => {
            const t = ref.ETYPES.find((x) => x.id === e.target.value);
            setAdding("");
            if (!t) return;
            const was = t.wf ? ref.WF[t.wf]?.label : null;
            if (
              !window.confirm(
                `${t.label} events will use this workflow${was ? ` instead of ${was}` : ""}. Continue?`,
              )
            )
              return;
            void run(() => ev.setTypeWorkflow(t.id, id), `${t.label} now uses this workflow`);
          }}
        >
          <option value="">+ Add an event type…</option>
          {others.map((e) => (
            <option key={e.id} value={e.id}>
              {e.label}
              {e.wf ? ` (now: ${ref.WF[e.wf]?.label ?? e.wf})` : ""}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

/* ---------- A stage and its steps ---------- */

function StageCard({
  wf,
  stage,
  index,
  last,
  roles,
  activeRoles,
  stepLabel,
  allSteps,
  open,
  setOpen,
  personOf,
  srcText,
  update,
  wfId,
}: {
  wf: Workflow;
  stage: WfStage;
  index: number;
  last: boolean;
  roles: Record<string, string>;
  activeRoles: { id: string; title: string }[];
  stepLabel: (id: string) => string;
  allSteps: WfStep[];
  open: Record<string, boolean>;
  setOpen: (f: (o: Record<string, boolean>) => Record<string, boolean>) => void;
  personOf: (roleId: string) => string | null;
  srcText: (src: string | undefined) => string;
  update: (fn: (w: Workflow, roles: Record<string, string>) => void) => void;
  wfId: string;
}) {
  const at = (w: Workflow) => w.stages[index];
  const moveStage = (dir: -1 | 1) =>
    update((w) => {
      const [s] = w.stages.splice(index, 1);
      w.stages.splice(index + dir, 0, s);
    });
  return (
    <section className="rounded-2xl bg-card p-4 shadow-[0_10px_30px_rgba(0,37,76,0.08)] sm:p-5">
      <div className="flex flex-wrap items-end gap-2">
        <span aria-hidden className="mb-2 h-5 w-1.5 rounded-full bg-[var(--bb-blue)]" />
        <div className="min-w-0 flex-1 basis-48">
          <Label htmlFor={`st-${index}`}>Stage {index + 1}</Label>
          <input
            id={`st-${index}`}
            className={cn(fieldClass, "font-semibold")}
            value={stage.name}
            maxLength={80}
            onChange={(e) => update((w) => void (at(w).name = e.target.value))}
          />
        </div>
        <div className="basis-52">
          <Label>Happens</Label>
          <select
            className={fieldClass}
            aria-label={`When stage ${index + 1} happens`}
            value={stage.scope ?? ""}
            onChange={(e) =>
              update((w) => void (at(w).scope = (e.target.value || undefined) as WfStage["scope"]))
            }
          >
            <option value="">Once per project</option>
            {(wf.monthly || wf.group === "tour") && (
              <option value="session">For every session / event day</option>
            )}
            {wf.monthly && <option value="month">Once per month</option>}
          </select>
        </div>
        <div className="flex gap-1">
          <Button
            size="icon"
            variant="ghost"
            aria-label="Move stage up"
            disabled={index === 0}
            onClick={() => moveStage(-1)}
          >
            <ArrowUp className="size-4" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label="Move stage down"
            disabled={last}
            onClick={() => moveStage(1)}
          >
            <ArrowDown className="size-4" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label="Remove stage"
            onClick={() => {
              if (
                stage.steps.length &&
                !window.confirm(
                  `Remove "${stage.name}" and its ${plural(stage.steps.length, "step")}?`,
                )
              )
                return;
              update((w) => void w.stages.splice(index, 1));
            }}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      </div>

      <ol className="mt-4 divide-y divide-border rounded-xl border border-border">
        {stage.steps.map((st, i) => {
          const set = (fn: (s: WfStep) => void) => update((w) => fn(at(w).steps[i]));
          const moveStep = (dir: -1 | 1) =>
            update((w) => {
              const steps = at(w).steps;
              const [s] = steps.splice(i, 1);
              steps.splice(i + dir, 0, s);
            });
          const isOpen = !!open[st.id];
          const holder = roles[st.id] ? personOf(roles[st.id]) : null;
          return (
            <li key={st.id} className="p-3">
              <div className="grid gap-2 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
                <div className="flex min-w-0 items-start gap-2">
                  <button
                    type="button"
                    aria-label={isOpen ? "Hide step details" : "Show step details"}
                    aria-expanded={isOpen}
                    className="mt-1.5 grid size-6 shrink-0 place-items-center rounded text-muted-foreground hover:bg-muted"
                    onClick={() => setOpen((o) => ({ ...o, [st.id]: !o[st.id] }))}
                  >
                    {isOpen ? (
                      <ChevronDown className="size-4" />
                    ) : (
                      <ChevronRight className="size-4" />
                    )}
                  </button>
                  <input
                    aria-label="Step"
                    className={cn(fieldClass, "font-medium")}
                    value={st.t}
                    maxLength={300}
                    onChange={(e) => set((s) => void (s.t = e.target.value))}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pl-8 lg:pl-0">
                  {needsDays(st.when.k) && (
                    <input
                      type="number"
                      min={0}
                      max={400}
                      aria-label="Days"
                      className={cn(compactFieldClass, "w-16")}
                      value={st.when.d ?? 0}
                      onChange={(e) =>
                        set(
                          (s) =>
                            void (s.when = {
                              ...s.when,
                              d: Math.max(0, Math.min(400, Number(e.target.value) || 0)),
                            }),
                        )
                      }
                    />
                  )}
                  <select
                    aria-label="Timing"
                    className={cn(compactFieldClass, "max-w-[15rem]")}
                    value={st.when.k}
                    onChange={(e) =>
                      set((s) => {
                        const k = e.target.value as WhenRule["k"];
                        s.when = needsDays(k) ? { k, d: s.when.d ?? 7 } : { k };
                      })
                    }
                  >
                    {KINDS.filter(
                      ([k]) =>
                        k !== "first" || wf.monthly || wf.group === "tour" || st.when.k === "first",
                    ).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Role"
                    className={cn(compactFieldClass, "max-w-[15rem]")}
                    value={roles[st.id] ?? ""}
                    onChange={(e) => update((_, r) => void (r[st.id] = e.target.value))}
                  >
                    <option value="">No role</option>
                    {activeRoles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.title}
                      </option>
                    ))}
                  </select>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-8"
                    aria-label="Move step up"
                    disabled={i === 0}
                    onClick={() => moveStep(-1)}
                  >
                    <ArrowUp className="size-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-8"
                    aria-label="Move step down"
                    disabled={i === stage.steps.length - 1}
                    onClick={() => moveStep(1)}
                  >
                    <ArrowDown className="size-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-8"
                    aria-label="Remove step"
                    onClick={() =>
                      update((w) => {
                        at(w).steps.splice(i, 1);
                        // Steps that waited for it no longer do.
                        for (const s of w.stages)
                          for (const x of s.steps)
                            if (x.after) x.after = x.after.filter((a) => a !== st.id);
                        // Its subtasks become plain steps.
                        for (const s of w.stages)
                          for (const x of s.steps) if (x.parent === st.id) delete x.parent;
                      })
                    }
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </div>
              <p className="mt-1 pl-8 text-xs text-muted-foreground">
                {ruleText(st.when)}
                {roles[st.id]
                  ? ` · goes to ${holder ?? "no one in this role yet"}`
                  : " · stays unassigned"}
                {st.after?.length ? ` · waits for: ${st.after.map(stepLabel).join(", ")}` : ""}
                {st.needs?.length
                  ? ` · waits for gate: ${st.needs.map((g) => wf.gates?.find((x) => x.id === g)?.name ?? g).join(", ")}`
                  : ""}
                {st.parent ? ` · step of: ${stepLabel(st.parent)}` : ""}
                {allSteps.some((x) => x.parent === st.id)
                  ? ` · main task (${allSteps.filter((x) => x.parent === st.id).length} steps)`
                  : ""}
              </p>
              {isOpen && (
                <div className="mt-3 grid gap-3 pl-8 md:grid-cols-2">
                  <div className="md:col-span-2">
                    <Label htmlFor={`d-${st.id}`}>Details (shown on the task)</Label>
                    <Textarea
                      id={`d-${st.id}`}
                      rows={2}
                      maxLength={4000}
                      value={st.desc ?? ""}
                      onChange={(e) => set((s) => void (s.desc = e.target.value || undefined))}
                    />
                  </div>
                  <div>
                    <Label>Waits for (unlocks once this step is done)</Label>
                    <select
                      className={fieldClass}
                      aria-label="Waits for"
                      value={st.after?.[0] ?? ""}
                      onChange={(e) =>
                        set(
                          (s) =>
                            void (s.after = e.target.value
                              ? [
                                  e.target.value,
                                  ...(s.after ?? []).slice(1).filter((x) => x !== e.target.value),
                                ]
                              : undefined),
                        )
                      }
                    >
                      <option value="">Nothing: starts straight away</option>
                      {allSteps
                        .filter((x) => x.id !== st.id)
                        .map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.t}
                          </option>
                        ))}
                    </select>
                    {(st.after?.length ?? 0) > 1 && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Also waits for {st.after!.slice(1).map(stepLabel).join(", ")}.
                      </p>
                    )}
                  </div>
                  <div>
                    <Label>Waits for a gate</Label>
                    <select
                      className={fieldClass}
                      aria-label="Waits for a gate"
                      value={st.needs?.[0] ?? ""}
                      onChange={(e) =>
                        set((s) => void (s.needs = e.target.value ? [e.target.value] : undefined))
                      }
                      disabled={!wf.gates?.length}
                    >
                      <option value="">
                        {wf.gates?.length ? "No gate" : "No gates in this workflow"}
                      </option>
                      {wf.gates?.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <Label>Step of (main task)</Label>
                    <select
                      className={fieldClass}
                      aria-label="Step of"
                      value={st.parent ?? ""}
                      onChange={(e) => set((s) => void (s.parent = e.target.value || undefined))}
                      disabled={allSteps.some((x) => x.parent === st.id)}
                    >
                      <option value="">Not a step: a task of its own</option>
                      {allSteps
                        .filter((x) => x.id !== st.id && !x.parent)
                        .map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.t}
                          </option>
                        ))}
                    </select>
                  </div>
                  {st.src && (
                    <p className="text-xs text-muted-foreground md:col-span-2">
                      Source: {srcText(st.src)}
                    </p>
                  )}
                </div>
              )}
            </li>
          );
        })}
        {!stage.steps.length && (
          <li className="p-3 text-sm text-muted-foreground">No steps yet.</li>
        )}
      </ol>
      <Button
        size="sm"
        variant="outline"
        className="mt-3"
        onClick={() => {
          const sid = newStepId(wfId);
          update((w) => {
            const prev = at(w).steps[at(w).steps.length - 1];
            at(w).steps.push({
              id: sid,
              t: "New step",
              txt: "",
              when: prev ? { ...prev.when } : { k: "before", d: 14 },
            });
          });
          setOpen((o) => ({ ...o, [sid]: true }));
        }}
      >
        <Plus className="size-4" /> Add a step
      </Button>
    </section>
  );
}

/* ---------- Gates ---------- */

function Gates({
  wf,
  update,
}: {
  wf: Workflow;
  update: (fn: (w: Workflow, roles: Record<string, string>) => void) => void;
}) {
  return (
    <Card>
      <h3 className="font-semibold">Gates</h3>
      <p className="mt-1 text-sm text-muted-foreground">
        Things another team does that a step waits for. A gate has no owner or due date: an admin or
        the project lead confirms it.
      </p>
      <ul className="mt-3 space-y-2">
        {(wf.gates ?? []).map((g, i) => (
          <li key={g.id} className="flex items-center gap-2">
            <input
              aria-label="Gate"
              className={fieldClass}
              value={g.name}
              maxLength={200}
              onChange={(e) => update((w) => void (w.gates![i].name = e.target.value))}
            />
            <Button
              size="icon"
              variant="ghost"
              aria-label="Remove gate"
              onClick={() =>
                update((w) => {
                  w.gates!.splice(i, 1);
                  for (const s of w.stages)
                    for (const x of s.steps)
                      if (x.needs) x.needs = x.needs.filter((n) => n !== g.id);
                })
              }
            >
              <Trash2 className="size-4" />
            </Button>
          </li>
        ))}
      </ul>
      <Button
        size="sm"
        variant="outline"
        className="mt-3"
        onClick={() =>
          update(
            (w) =>
              void (w.gates = [
                ...(w.gates ?? []),
                { id: `G-${Date.now().toString(36)}`, name: "New gate" },
              ]),
          )
        }
      >
        <Plus className="size-4" /> Add a gate
      </Button>
    </Card>
  );
}

/* ---------- History ---------- */

const ACTION: Record<ev.WorkflowChange["action"], string> = {
  create: "Created",
  save: "Edited",
  restore: "Restored",
  delete: "Removed",
  link: "Event types",
};

function History({ id }: { id: string }) {
  const q = useQuery({
    queryKey: ["cc-workflow-history", id],
    queryFn: () => ev.workflowHistory(id),
  });
  const run = useWorkflowRun();
  const rows = q.data ?? [];
  return (
    <Card>
      <h3 className="font-semibold">Change history</h3>
      {!rows.length ? (
        <p className="mt-1 text-sm text-muted-foreground">No changes made in the app yet.</p>
      ) : (
        <ul className="mt-2 divide-y divide-border">
          {rows.map((h) => (
            <li
              key={h.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
            >
              <span className="min-w-0">
                <span className="font-medium">{ACTION[h.action]}</span>
                {h.summary ? ` · ${h.summary}` : ""}
                <span className="text-muted-foreground">
                  {" "}
                  · {h.by_label} ·{" "}
                  {new Date(h.at).toLocaleString("en-AU", {
                    day: "numeric",
                    month: "short",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </span>
              </span>
              {h.previous && h.action !== "link" && h.action !== "create" ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (
                      !window.confirm(
                        "Put back the version from before this change? Your current version stays in the history.",
                      )
                    )
                      return;
                    void run(() => ev.restoreWorkflow(h.id), "Earlier version restored");
                  }}
                >
                  Restore the version before this
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
