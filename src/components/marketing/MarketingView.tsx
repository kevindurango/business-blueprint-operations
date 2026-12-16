// Marketing: the content calendar, approvals, campaigns and (for managers) who has access.
// Only Marketing members and Command Centre admins get here; the database refuses everyone else anyway.
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { fmtTime, plural, today } from "@/lib/cc/dates";
import { Card, Empty, fieldClass, Section } from "@/components/cc/bits";
import { PageHero } from "@/components/cc/Hero";
import {
  canReview,
  removeMember,
  savePlatform,
  setMember,
  useMarketing,
  type MkData,
  type MkLevel,
} from "@/lib/marketing/data";
import { MarketingCalendar, Row } from "./Calendar";
import { CampaignsView } from "./Campaigns";
import { ContentPanel, useMkRun } from "./ContentPanel";
import { isOverdue, isOpenWork } from "./parts";

export type MkPart = "calendar" | "approvals" | "campaigns" | "access";
export const MK_PARTS: [MkPart, string][] = [
  ["calendar", "Calendar"],
  ["approvals", "Approvals"],
  ["campaigns", "Campaigns"],
  ["access", "Access"],
];

export function MarketingView({
  part,
  onPart,
  tabs,
}: {
  part: MkPart;
  onPart: (p: MkPart) => void;
  /** Show the section's own tabs (the team view; admins use the Command Centre's sub-tabs). */
  tabs?: boolean;
}) {
  const q = useMarketing(true);
  const [panel, setPanel] = useState<null | {
    id: string | null;
    defaults?: Record<string, unknown>;
  }>(null);
  if (q.isLoading) return <p className="mt-6 text-sm text-muted-foreground">Loading Marketing…</p>;
  if (q.isError)
    return (
      <div className="mt-6">
        <Empty>Couldn't load Marketing ({(q.error as Error).message}).</Empty>
      </div>
    );
  const d = q.data!;
  if (!d.level)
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
  const visibleParts = MK_PARTS.filter(([p]) => p !== "access" || d.level === "manager");
  const open = (id: string) => setPanel({ id });

  return (
    <div>
      <PageHero
        compact
        title="Marketing"
        sub={`${plural(live.length, "piece")} planned · ${myOpen.length} with you · ${mineToReview.length} waiting for your review${overdue.length ? ` · ${overdue.length} overdue` : ""}`}
      >
        {tabs && (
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
              </button>
            ))}
          </div>
        )}
      </PageHero>

      <div className="mt-4">
        {part === "calendar" && (
          <MarketingCalendar
            d={d}
            onOpen={open}
            onCreate={(defaults) => setPanel({ id: null, defaults })}
          />
        )}
        {part === "approvals" && <Approvals d={d} waiting={mineToReview} onOpen={open} />}
        {part === "campaigns" && (
          <CampaignsView
            d={d}
            onOpen={open}
            onCreate={(defaults) => setPanel({ id: null, defaults })}
          />
        )}
        {part === "access" &&
          (d.level === "manager" ? (
            <Access d={d} />
          ) : (
            <Empty>Only Marketing managers manage access.</Empty>
          ))}
      </div>

      {panel && (
        <ContentPanel
          key={panel.id ?? "new"}
          d={d}
          id={panel.id}
          defaults={panel.defaults as never}
          onClose={() => setPanel(null)}
          onOpen={(id) => setPanel({ id })}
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
  ["manager", "Manager", "Everything: assign, review, campaigns, access"],
  ["member", "Member", "Create content, work on their own, submit for review"],
  ["approver", "Approver", "Review: approve or request revisions"],
];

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
