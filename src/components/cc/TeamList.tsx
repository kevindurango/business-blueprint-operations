import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import * as act from "@/lib/cc/data";
import type { Person } from "@/lib/cc/types";
import { cn } from "@/lib/utils";
import { Label, Pill, fieldClass } from "./bits";
import { useCc, useRun } from "./context";

/** Admin: who's on the team list, and which sign-in email links to each person. */
export function TeamList() {
  const { m } = useCc();
  const [adding, setAdding] = useState(false);
  const everyone = [...m.data.people].sort(
    (a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name),
  );
  const unlinked = everyone.filter((p) => p.active && !p.email).length;
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-[28px] font-semibold leading-tight tracking-tight">
          Team list
        </h1>
        {!adding && (
          <Button size="sm" onClick={() => setAdding(true)}>
            + Add person
          </Button>
        )}
      </div>
      <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
        Each person signs in to the calendar with the email set here (and confirms it from the email
        they're sent). That links them to their worklist. Admins are the calendar's admins; everyone
        else here sees only their own work and the team's standard work, never restricted projects.
      </p>
      {unlinked > 0 && (
        <p className="mt-2 text-sm text-[var(--bb-warn-ink)]">
          {unlinked} {unlinked === 1 ? "person has" : "people have"} no sign-in email yet, so they
          can't open their worklist.
        </p>
      )}
      {adding && (
        <div className="mt-4">
          <PersonForm onDone={() => setAdding(false)} />
        </div>
      )}
      <ul className="mt-4 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {everyone.map((p) => (
          <PersonRow key={p.id} p={p} />
        ))}
      </ul>
    </div>
  );
}

function PersonRow({ p }: { p: Person }) {
  const [editing, setEditing] = useState(false);
  if (editing)
    return (
      <li className="bg-muted/30 p-3">
        <PersonForm p={p} onDone={() => setEditing(false)} />
      </li>
    );
  return (
    <li
      className={cn(
        "flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 hover:bg-muted/30",
        !p.active && "opacity-60",
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="font-semibold">
          {p.name}
          {!p.active && (
            <span className="font-normal text-muted-foreground"> · no longer on the team</span>
          )}
        </div>
        <div className="truncate text-xs text-muted-foreground">
          {p.role_title || "No role written"}
        </div>
      </div>
      <div className="text-xs sm:w-72">
        {p.email ? (
          <span className="text-muted-foreground">{p.email}</span>
        ) : (
          <Pill className={p.active ? "cc-tone-warn" : "bg-muted text-muted-foreground"}>
            No sign-in email
          </Pill>
        )}
      </div>
      <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
        Edit
      </Button>
    </li>
  );
}

function PersonForm({ p, onDone }: { p?: Person; onDone: () => void }) {
  const run = useRun();
  const [f, setF] = useState({
    name: p?.name ?? "",
    role_title: p?.role_title ?? "",
    email: p?.email ?? "",
    active: p?.active ?? true,
  });
  const key = p?.id ?? "new";
  return (
    <form
      className="grid gap-3 rounded-xl border border-border bg-card p-4 md:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!f.name.trim()) return toast.error("Enter their name");
        if (f.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim()))
          return toast.error("That email doesn't look right");
        void run(
          () =>
            act.savePerson(p?.id ?? null, {
              name: f.name.trim(),
              role_title: f.role_title.trim(),
              email: f.email || null,
              active: f.active,
            }),
          p ? "Saved" : "Added to the team list",
        ).then((ok) => ok && onDone());
      }}
    >
      <div>
        <Label htmlFor={`pn-${key}`}>Name</Label>
        <input
          id={`pn-${key}`}
          className={fieldClass}
          value={f.name}
          maxLength={160}
          onChange={(e) => setF({ ...f, name: e.target.value })}
          required
        />
      </div>
      <div>
        <Label htmlFor={`pr-${key}`}>Role</Label>
        <input
          id={`pr-${key}`}
          className={fieldClass}
          value={f.role_title}
          maxLength={300}
          onChange={(e) => setF({ ...f, role_title: e.target.value })}
        />
      </div>
      <div>
        <Label htmlFor={`pe-${key}`}>Sign-in email</Label>
        <input
          id={`pe-${key}`}
          type="email"
          className={fieldClass}
          value={f.email}
          onChange={(e) => setF({ ...f, email: e.target.value })}
          placeholder="name@businessblueprint.com"
        />
      </div>
      <label className="flex items-center gap-2 self-end text-sm">
        <input
          type="checkbox"
          checked={f.active}
          onChange={(e) => setF({ ...f, active: e.target.checked })}
        />{" "}
        On the team
      </label>
      <div className="flex gap-2 md:col-span-2">
        <Button size="sm" type="submit">
          {p ? "Save" : "Add person"}
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
