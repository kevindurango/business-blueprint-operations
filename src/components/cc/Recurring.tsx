import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { fmtDate, today } from "@/lib/cc/dates";
import { PRIORITIES, PRIORITY_LABEL } from "@/lib/cc/types";
import {
  CADENCES,
  RECURRING_QUERY_KEY,
  deleteRecurring,
  repeatText,
  saveRecurring,
  useRecurring,
  type Cadence,
  type Recurring,
  type RoleLite,
} from "@/lib/cc/recurring";
import { Avatar, Empty, Label, LoadingPage, Pill, Section, fieldClass } from "./bits";
import { PageHero } from "./Hero";
import { useCc, useRun } from "./context";

/** Setup › Repeating tasks: every repeat, who gets it, when the next one is due; pause, edit or stop. */
export function RecurringView() {
  const { m } = useCc();
  const q = useRecurring(true);
  const [editing, setEditing] = useState<Recurring | "new" | null>(null);
  if (q.isLoading) return <LoadingPage />;
  const { rules = [], roles = [], ready = true } = q.data ?? {};
  const nextOf = (r: Recurring) =>
    m.data.tasks
      .filter((t) => t.recurring_id === r.id && t.status !== "done")
      .map((t) => t.due)
      .filter((d): d is string => !!d)
      .sort()[0] ?? null;
  const assignee = (r: Recurring) => {
    const role = roles.find((x) => x.id === r.role_id);
    const pid = role?.person_id ?? r.person_id;
    return { role: role?.title ?? null, person: m.person(pid)?.name ?? null };
  };
  return (
    <div>
      <PageHero
        eyebrow="Setup"
        title="Repeating tasks"
        sub="Tasks that come back on a schedule. Each repeat appears in the assignee's worklist ahead of its due date: daily 2 days ahead, weekly 2 weeks, biweekly 3 weeks, monthly 5 weeks, annual 8 weeks."
        action={
          !editing && (
            <Button size="sm" onClick={() => setEditing("new")}>
              + New repeating task
            </Button>
          )
        }
      />
      {!ready && (
        <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Repeating tasks need the database update (20261210_02_cc_recurring_tasks.sql) before they
          can be saved.
        </p>
      )}
      {editing && (
        <RuleForm
          rule={editing === "new" ? null : editing}
          roles={roles}
          onDone={() => setEditing(null)}
        />
      )}
      <Section title="All repeating tasks" count={rules.length}>
        {!rules.length ? (
          <Empty>No repeating tasks yet.</Empty>
        ) : (
          <ul className="cc-tasklist divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
            {rules.map((r) => {
              const a = assignee(r);
              const next = nextOf(r);
              return (
                <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                  <div className="min-w-0 flex-1 basis-64">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={cn("font-medium", !r.active && "text-muted-foreground")}>
                        {r.title}
                      </span>
                      {!r.active && <Pill className="bg-muted text-muted-foreground">Paused</Pill>}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {repeatText(r)} · from {fmtDate(r.anchor)}
                      {next && r.active ? ` · next due ${fmtDate(next)}` : ""}
                    </div>
                  </div>
                  <div className="flex min-w-0 basis-56 items-center gap-2 text-sm">
                    <Avatar name={a.person} size={24} />
                    <span className="min-w-0 sm:truncate">
                      {a.person ?? (
                        <span className="text-[var(--bb-bad-ink)]">No one assigned</span>
                      )}
                      {a.role && <span className="text-muted-foreground"> · {a.role}</span>}
                    </span>
                  </div>
                  <RuleActions rule={r} onEdit={() => setEditing(r)} />
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </div>
  );
}

function RuleActions({ rule, onEdit }: { rule: Recurring; onEdit: () => void }) {
  const { actor } = useCc();
  const run = useRun();
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const after = () => void qc.invalidateQueries({ queryKey: RECURRING_QUERY_KEY });
  return (
    <div className="flex shrink-0 flex-wrap gap-1.5">
      <Button size="sm" variant="outline" onClick={onEdit}>
        Edit
      </Button>
      <Button
        size="sm"
        variant="outline"
        onClick={() =>
          void run(
            () => saveRecurring(actor, rule.id, { active: !rule.active }),
            rule.active ? "Paused: no new repeats until resumed" : "Resumed",
          ).then(after)
        }
      >
        {rule.active ? "Pause" : "Resume"}
      </Button>
      {confirm ? (
        <>
          <Button
            size="sm"
            variant="destructive"
            onClick={() =>
              void run(() => deleteRecurring(rule.id), "Stopped. Tasks already created stay.").then(
                after,
              )
            }
          >
            Stop for good
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
            Keep
          </Button>
        </>
      ) : (
        <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}>
          Stop
        </Button>
      )}
    </div>
  );
}

function RuleForm({
  rule,
  roles,
  onDone,
}: {
  rule: Recurring | null;
  roles: RoleLite[];
  onDone: () => void;
}) {
  const { m, actor } = useCc();
  const run = useRun();
  const qc = useQueryClient();
  const [f, setF] = useState({
    title: rule?.title ?? "",
    description: rule?.description ?? "",
    who: rule?.role_id ? `role:${rule.role_id}` : rule?.person_id ? `person:${rule.person_id}` : "",
    cadence: (rule?.cadence ?? "weekly") as Cadence,
    anchor: rule?.anchor ?? today(),
    lead: String(rule?.lead_days ?? 0),
    priority: rule?.priority ?? "normal",
    projectId: rule?.project_id ?? "",
  });
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  const activeRoles = roles.filter((r) => r.active);
  // One entry per person: role holders are chosen through their role (so the task follows the role if it changes
  // hands), everyone else directly. Roles no one holds yet come last.
  const whoOptions = useMemo(() => {
    const opts: { value: string; label: string; sort: string }[] = [];
    for (const p of m.people) {
      const held = activeRoles.filter((r) => r.person_id === p.id);
      if (held.length)
        for (const r of held)
          opts.push({ value: `role:${r.id}`, label: `${p.name} · ${r.title}`, sort: p.name });
      else opts.push({ value: `person:${p.id}`, label: p.name, sort: p.name });
    }
    opts.sort((a, b) => a.sort.localeCompare(b.sort));
    for (const r of activeRoles.filter((x) => !x.person_id || !m.person(x.person_id)))
      opts.push({ value: `role:${r.id}`, label: `${r.title} (no one yet)`, sort: "~" });
    // An older task set to a role holder directly: keep it selectable.
    if (f.who && !opts.some((o) => o.value === f.who) && f.who.startsWith("person:")) {
      const p = m.person(f.who.slice(7));
      if (p) opts.unshift({ value: f.who, label: `${p.name} (directly, not by role)`, sort: "" });
    }
    return opts.map((o) => [o.value, o.label] as const);
  }, [m, activeRoles, f.who]);
  return (
    <form
      className="mb-6 grid gap-3 rounded-2xl bg-card p-5 shadow-[0_10px_30px_rgba(0,37,76,0.08)] md:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!f.title.trim()) return toast.error("Give the task a title");
        if (!f.who) return toast.error("Choose a role or person");
        const lead = Math.max(0, Math.min(120, Number(f.lead) || 0));
        const [kind, id] = f.who.split(":");
        void run(
          () =>
            saveRecurring(actor, rule?.id ?? null, {
              title: f.title.trim().slice(0, 250),
              description: f.description.slice(0, 4000),
              role_id: kind === "role" ? id : null,
              person_id: kind === "person" ? id : null,
              cadence: f.cadence,
              anchor: f.anchor,
              lead_days: lead,
              priority: f.priority,
              project_id: f.projectId || null,
            }),
          rule ? "Repeating task updated" : "Repeating task created",
        ).then((ok) => {
          void qc.invalidateQueries({ queryKey: RECURRING_QUERY_KEY });
          if (ok) onDone();
        });
      }}
    >
      <h2 className="font-display text-xl font-semibold md:col-span-2">
        {rule ? "Edit repeating task" : "New repeating task"}
      </h2>
      <div className="md:col-span-2">
        <Label htmlFor="rc-title">Task</Label>
        <input
          id="rc-title"
          className={fieldClass}
          value={f.title}
          maxLength={250}
          required
          onChange={(e) => set({ title: e.target.value })}
        />
      </div>
      <div className="md:col-span-2">
        <Label htmlFor="rc-desc">Details</Label>
        <Textarea
          id="rc-desc"
          rows={2}
          maxLength={4000}
          value={f.description}
          onChange={(e) => set({ description: e.target.value })}
        />
      </div>
      <div>
        <Label htmlFor="rc-who">Assign to</Label>
        <select
          id="rc-who"
          className={fieldClass}
          value={f.who}
          onChange={(e) => set({ who: e.target.value })}
          required
        >
          <option value="">Choose…</option>
          {whoOptions.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label htmlFor="rc-cad">Repeats</Label>
        <select
          id="rc-cad"
          className={fieldClass}
          value={f.cadence}
          onChange={(e) => set({ cadence: e.target.value as Cadence })}
        >
          {CADENCES.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label htmlFor="rc-anchor">First date</Label>
        <input
          id="rc-anchor"
          type="date"
          className={fieldClass}
          value={f.anchor}
          required
          onChange={(e) => set({ anchor: e.target.value })}
        />
        <p className="mt-1 text-xs text-muted-foreground">
          E.g. the first send date. Later repeats follow from it.
        </p>
      </div>
      <div>
        <Label htmlFor="rc-lead">Due how many days before that date</Label>
        <input
          id="rc-lead"
          type="number"
          min={0}
          max={120}
          className={fieldClass}
          value={f.lead}
          onChange={(e) => set({ lead: e.target.value })}
        />
        <p className="mt-1 text-xs text-muted-foreground">
          0 = due on the date. Weekend due dates move to the Friday.
        </p>
      </div>
      <div>
        <Label htmlFor="rc-prio">Priority</Label>
        <select
          id="rc-prio"
          className={fieldClass}
          value={f.priority}
          onChange={(e) => set({ priority: e.target.value as Recurring["priority"] })}
        >
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABEL[p]}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label htmlFor="rc-proj">Project (optional)</Label>
        <select
          id="rc-proj"
          className={fieldClass}
          value={f.projectId}
          onChange={(e) => set({ projectId: e.target.value })}
        >
          <option value="">No project (day-to-day)</option>
          {m.projects
            .filter((p) => p.status !== "completed" && p.status !== "cancelled")
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </select>
      </div>
      <div className="flex gap-2 md:col-span-2">
        <Button type="submit" size="sm">
          {rule ? "Save" : "Create"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** "Repeats" picker for the task forms. Repeating tasks are managed under Setup › Repeating tasks. */
export function RepeatField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div>
      <Label htmlFor={id}>Repeats</Label>
      <select
        id={id}
        className={fieldClass}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="none">Doesn't repeat</option>
        {CADENCES.map(([c, label]) => (
          <option key={c} value={c}>
            {label}
          </option>
        ))}
      </select>
      {value !== "none" && (
        <p className="mt-1 text-xs text-muted-foreground">
          Repeats from the due date. Manage it under Setup › Repeating tasks.
        </p>
      )}
    </div>
  );
}
