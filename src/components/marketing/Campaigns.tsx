// Campaigns: groups of content (e.g. "February 2027 Conference"), each optionally tied to its Command Centre
// project. A campaign's page shows its content in the calendar and list views.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ArrowLeft, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { fmtDateYear, plural } from "@/lib/cc/dates";
import { Card, Empty, fieldClass, Section } from "@/components/cc/bits";
import {
  saveCampaign,
  type CampaignInput,
  type MkCampaign,
  type MkData,
} from "@/lib/marketing/data";
import { MarketingCalendar } from "./Calendar";
import { useMkRun } from "./ContentPanel";
import { Field, personName } from "./parts";

const db = supabase as unknown as SupabaseClient;
const STATUS: Record<MkCampaign["status"], string> = {
  planning: "Planning",
  active: "Active",
  completed: "Completed",
  archived: "Archived",
};

function useProjects() {
  return useQuery({
    queryKey: ["marketing", "projects"],
    staleTime: 60_000,
    queryFn: async () => {
      const r = await db
        .from("cc_projects")
        .select("id,name,status")
        .neq("status", "cancelled")
        .order("name");
      return (r.data ?? []) as { id: string; name: string; status: string }[];
    },
  });
}

export function CampaignsView({
  d,
  onOpen,
  onCreate,
}: {
  d: MkData;
  onOpen: (id: string) => void;
  onCreate: (defaults: { campaign_id?: string | null; publish_date?: string | null }) => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<MkCampaign | "new" | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const manager = d.level === "manager";
  const camp = openId ? d.campaigns.find((c) => c.id === openId) : null;

  if (camp) {
    const items = d.content.filter((c) => c.campaign_id === camp.id && c.status !== "archived");
    const published = items.filter((c) => c.status === "published").length;
    return (
      <div>
        <Button variant="ghost" size="sm" onClick={() => setOpenId(null)}>
          <ArrowLeft className="size-4" /> All campaigns
        </Button>
        <Card className="mt-2">
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1">
              <span className="text-xs font-semibold text-muted-foreground">
                {STATUS[camp.status]}
              </span>
              <h2 className="bb-heading text-2xl">{camp.name}</h2>
              <p className="text-sm text-muted-foreground">
                {camp.start_date ? fmtDateYear(camp.start_date) : "No start"} →{" "}
                {camp.end_date ? fmtDateYear(camp.end_date) : "no end date"}
                {camp.owner_id ? ` · Owner: ${personName(d, camp.owner_id)}` : ""}
              </p>
            </div>
            {manager && (
              <Button size="sm" variant="outline" onClick={() => setEditing(camp)}>
                Edit campaign
              </Button>
            )}
          </div>
          {camp.description && (
            <p className="mt-2 whitespace-pre-wrap text-sm">{camp.description}</p>
          )}
          <dl className="mt-3 grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
            {camp.objective && (
              <div>
                <dt className="text-xs text-muted-foreground">Objective</dt>
                <dd>{camp.objective}</dd>
              </div>
            )}
            {camp.audience && (
              <div>
                <dt className="text-xs text-muted-foreground">Audience</dt>
                <dd>{camp.audience}</dd>
              </div>
            )}
            <div>
              <dt className="text-xs text-muted-foreground">Content</dt>
              <dd>
                {plural(items.length, "piece")} · {published} published
              </dd>
            </div>
          </dl>
          <div className="mt-3 rounded-lg bg-muted/50 p-3 text-sm">
            <div className="text-xs font-semibold text-muted-foreground">Performance summary</div>
            {camp.performance ? (
              <p className="mt-1 whitespace-pre-wrap">{camp.performance}</p>
            ) : (
              <p className="mt-1 text-muted-foreground">
                Nothing recorded yet. Results are added by hand until analytics are connected;
                nothing here is estimated.
              </p>
            )}
          </div>
        </Card>
        <div className="mt-4">
          <MarketingCalendar d={d} campaignId={camp.id} onOpen={onOpen} onCreate={onCreate} />
        </div>
        {editing && (
          <CampaignForm
            d={d}
            campaign={editing === "new" ? null : editing}
            onDone={() => setEditing(null)}
          />
        )}
      </div>
    );
  }

  const list = d.campaigns.filter((c) => showArchived || c.status !== "archived");
  return (
    <div>
      <Section
        title="Campaigns"
        count={list.length}
        action={
          manager && (
            <Button size="sm" onClick={() => setEditing("new")}>
              <Plus className="size-4" /> New campaign
            </Button>
          )
        }
        description="Group content under a campaign to see it together and track its progress."
      >
        {list.length ? (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {list.map((c) => {
              const items = d.content.filter(
                (x) => x.campaign_id === c.id && x.status !== "archived",
              );
              const done = items.filter((x) => x.status === "published").length;
              const pct = items.length ? Math.round((done / items.length) * 100) : 0;
              return (
                <Card key={c.id} onClick={() => setOpenId(c.id)}>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold">
                      {STATUS[c.status]}
                    </span>
                    {c.project_id && (
                      <span className="text-[11px] text-muted-foreground">Linked to a project</span>
                    )}
                  </div>
                  <div className="mt-1.5 font-semibold">{c.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {c.start_date ? fmtDateYear(c.start_date) : "No start"} →{" "}
                    {c.end_date ? fmtDateYear(c.end_date) : "no end"}
                    {c.owner_id ? ` · ${personName(d, c.owner_id)}` : ""}
                  </div>
                  <div className="mt-3 h-2 rounded-full bg-muted">
                    <div
                      className="h-2 rounded-full bg-[var(--bb-green)]"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {plural(items.length, "piece")} · {done} published
                  </div>
                </Card>
              );
            })}
          </div>
        ) : (
          <Empty>No campaigns yet.{manager ? " Create one to group content together." : ""}</Empty>
        )}
        {d.campaigns.some((c) => c.status === "archived") && (
          <label className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
            />{" "}
            Show archived campaigns
          </label>
        )}
      </Section>
      {editing && (
        <CampaignForm
          d={d}
          campaign={editing === "new" ? null : editing}
          onDone={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function CampaignForm({
  d,
  campaign,
  onDone,
}: {
  d: MkData;
  campaign: MkCampaign | null;
  onDone: () => void;
}) {
  const run = useMkRun();
  const projects = useProjects();
  const [f, setF] = useState<CampaignInput>(() =>
    campaign ? { ...campaign } : { name: "", status: "planning", owner_id: d.me },
  );
  const set = (k: keyof CampaignInput, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  const text = (k: "name" | "objective" | "audience", label: string) => (
    <Field label={label} htmlFor={`mkc-${k}`}>
      <input
        id={`mkc-${k}`}
        className={fieldClass}
        value={(f[k] as string) ?? ""}
        onChange={(e) => set(k, e.target.value)}
      />
    </Field>
  );
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-2 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={campaign ? "Edit campaign" : "New campaign"}
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-card p-5 shadow-xl">
        <h2 className="text-lg font-semibold">{campaign ? "Edit campaign" : "New campaign"}</h2>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">{text("name", "Campaign name")}</div>
          <Field label="Description" htmlFor="mkc-description" className="sm:col-span-2">
            <Textarea
              id="mkc-description"
              rows={3}
              value={f.description ?? ""}
              onChange={(e) => set("description", e.target.value)}
            />
          </Field>
          {text("objective", "Objective")}
          {text("audience", "Target audience")}
          <Field label="Start date" htmlFor="mkc-start">
            <input
              id="mkc-start"
              type="date"
              className={fieldClass}
              value={f.start_date ?? ""}
              onChange={(e) => set("start_date", e.target.value || null)}
            />
          </Field>
          <Field label="End date" htmlFor="mkc-end">
            <input
              id="mkc-end"
              type="date"
              className={fieldClass}
              value={f.end_date ?? ""}
              onChange={(e) => set("end_date", e.target.value || null)}
            />
          </Field>
          <Field label="Status" htmlFor="mkc-status">
            <select
              id="mkc-status"
              className={fieldClass}
              value={f.status}
              onChange={(e) => set("status", e.target.value)}
            >
              {Object.entries(STATUS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Owner" htmlFor="mkc-owner">
            <select
              id="mkc-owner"
              className={fieldClass}
              value={f.owner_id ?? ""}
              onChange={(e) => set("owner_id", e.target.value || null)}
            >
              <option value="">No owner</option>
              {d.people
                .filter((p) => p.active)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </Field>
          <Field
            label="Command Centre project (optional)"
            htmlFor="mkc-project"
            className="sm:col-span-2"
          >
            <select
              id="mkc-project"
              className={fieldClass}
              value={f.project_id ?? ""}
              onChange={(e) => set("project_id", e.target.value || null)}
            >
              <option value="">Not linked</option>
              {(projects.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Performance summary (entered by hand)"
            htmlFor="mkc-perf"
            className="sm:col-span-2"
          >
            <Textarea
              id="mkc-perf"
              rows={2}
              value={f.performance ?? ""}
              onChange={(e) => set("performance", e.target.value)}
              placeholder="e.g. 214 registrations from the promo emails (from Ontraport)"
            />
          </Field>
        </div>
        <div className="mt-5 flex gap-2">
          <Button
            disabled={!f.name?.trim()}
            onClick={() =>
              void run(
                async () => {
                  const {
                    name,
                    description,
                    objective,
                    audience,
                    start_date,
                    end_date,
                    status,
                    owner_id,
                    project_id,
                    performance,
                  } = f;
                  await saveCampaign(campaign?.id ?? null, {
                    name: name!.trim(),
                    description,
                    objective,
                    audience,
                    start_date,
                    end_date,
                    status,
                    owner_id,
                    project_id,
                    performance,
                  });
                  onDone();
                },
                campaign ? "Campaign saved" : "Campaign created",
              )
            }
          >
            {campaign ? "Save" : "Create campaign"}
          </Button>
          <Button variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        </div>
        <p className={cn("mt-2 text-xs text-muted-foreground")}>
          Linking a project puts this campaign's content tasks under that project in the Command
          Centre.
        </p>
      </div>
    </div>
  );
}
