import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import * as ev from "@/lib/cc/event-actions";
import { EVENTS_QUERY_KEY, useEventData, type Role } from "@/lib/cc/events";
import { Card, Empty, Label, fieldClass } from "./bits";
import { useCc, useRun } from "./context";

/** Admin: the roles workflow steps are assigned to, and who fills each one. Titles only. */
export function RolesView() {
  const q = useEventData(true);
  const [adding, setAdding] = useState(false);
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading roles…</p>;
  if (q.isError) return <Empty>Couldn't load roles ({(q.error as Error).message}).</Empty>;
  const roles = q.data!.roles;
  const stepCount = (id: string) => q.data!.stepRoles.filter((s) => s.role_id === id).length;
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-[28px] font-semibold leading-tight tracking-tight">
          Roles
        </h1>
        {!adding && (
          <Button size="sm" onClick={() => setAdding(true)}>
            + Add role
          </Button>
        )}
      </div>
      <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
        When an event's workflow is approved, each step goes to the person in its role, or to the
        backup if that person isn't on the team list. Which role does each step is set in Events &
        workflows → Workflows.
      </p>
      {adding && (
        <div className="mt-4">
          <NewRole sort={roles.length + 1} onDone={() => setAdding(false)} />
        </div>
      )}
      {!roles.length ? (
        <div className="mt-4">
          <Empty>No roles yet. Run the roles set-up SQL, or add them here.</Empty>
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                {["Role", "Person", "Backup", "Workflow steps", ""].map((h, i) => (
                  <th key={i} className="px-3 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {roles.map((r) => (
                <RoleRow key={r.id} r={r} steps={stepCount(r.id)} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function useRolesRun() {
  const run = useRun();
  const qc = useQueryClient();
  return (fn: () => Promise<unknown>, success?: string) =>
    run(fn, success).then(async (ok) => {
      await qc.invalidateQueries({ queryKey: EVENTS_QUERY_KEY });
      return ok;
    });
}

function RoleRow({ r, steps }: { r: Role; steps: number }) {
  const { m } = useCc();
  const run = useRolesRun();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(r.title);
  const personSelect = (
    label: string,
    value: string | null,
    field: "person_id" | "backup_person_id",
  ) => (
    <select
      className={cn(fieldClass, "h-8 min-w-[170px]")}
      aria-label={`${label} for ${r.title}`}
      value={value ?? ""}
      disabled={!r.active}
      onChange={(e) =>
        void run(() => ev.saveRole(r.id, { [field]: e.target.value || null }), "Saved")
      }
    >
      <option value="">{field === "person_id" ? "No one yet" : "No backup"}</option>
      {m.people.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </select>
  );
  return (
    <tr className={cn(!r.active && "opacity-60")}>
      <td className="px-3 py-2 font-medium">
        {editing ? (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!title.trim()) return toast.error("Give the role a title");
              void run(
                () => ev.saveRole(r.id, { title: title.trim().slice(0, 120) }),
                "Role renamed",
              ).then((ok) => ok && setEditing(false));
            }}
          >
            <input
              className={cn(fieldClass, "h-8")}
              value={title}
              maxLength={120}
              onChange={(e) => setTitle(e.target.value)}
              aria-label="Role title"
            />
            <Button size="sm" type="submit">
              Save
            </Button>
          </form>
        ) : (
          <>
            {r.title}
            {!r.active && <span className="ml-1 text-xs text-muted-foreground">(not in use)</span>}
          </>
        )}
      </td>
      <td className="px-3 py-2">{personSelect("Person", r.person_id, "person_id")}</td>
      <td className="px-3 py-2">
        {personSelect("Backup", r.backup_person_id, "backup_person_id")}
      </td>
      <td className="px-3 py-2 tabular-nums">{steps || ""}</td>
      <td className="whitespace-nowrap px-3 py-2 text-right">
        {!editing && (
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
            Rename
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            void run(
              () => ev.saveRole(r.id, { active: !r.active }),
              r.active ? "Role taken out of use" : "Role back in use",
            )
          }
        >
          {r.active ? "Take out of use" : "Use again"}
        </Button>
      </td>
    </tr>
  );
}

function NewRole({ sort, onDone }: { sort: number; onDone: () => void }) {
  const { m } = useCc();
  const run = useRolesRun();
  const [title, setTitle] = useState("");
  const [person, setPerson] = useState("");
  return (
    <Card>
      <form
        className="grid gap-3 md:grid-cols-[1fr_240px_auto] md:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return toast.error("Give the role a title");
          void run(
            () =>
              ev.saveRole(null, {
                title: title.trim().slice(0, 120),
                person_id: person || null,
                sort,
              }),
            "Role added",
          ).then((ok) => ok && onDone());
        }}
      >
        <div>
          <Label htmlFor="role-title">Role title</Label>
          <input
            id="role-title"
            className={fieldClass}
            value={title}
            maxLength={120}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </div>
        <div>
          <Label htmlFor="role-person">Person</Label>
          <select
            id="role-person"
            className={fieldClass}
            value={person}
            onChange={(e) => setPerson(e.target.value)}
          >
            <option value="">No one yet</option>
            {m.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex gap-2">
          <Button size="sm" type="submit">
            Add role
          </Button>
          <Button size="sm" type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}
