// One content piece: create or edit it, its files and links, the workflow buttons, review history, activity
// and comments. Opens as a side panel over the calendar.
import { useQueryClient } from "@tanstack/react-query";
import { friendlyError } from "@/lib/friendly-error";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ExternalLink, FileText, Link2, Paperclip, Trash2 } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { fmtDate, fmtTime } from "@/lib/cc/dates";
import { fieldClass } from "@/components/cc/bits";
import {
  addComment,
  addLink,
  archive,
  canCreate,
  removeComment,
  canEdit,
  canReview,
  CATEGORIES,
  CONTENT_TYPES,
  createContent,
  fileUrl,
  FORMATS,
  loadActivity,
  PLANNING,
  PRIORITIES,
  publish,
  removeAttachment,
  review,
  setCollaborators,
  setPlatforms,
  setStatus,
  statusOf,
  submitForReview,
  TIME_ZONES,
  TZ_LABEL,
  updateContent,
  uploadFile,
  useMkRefresh,
  type ContentInput,
  type MkActivity,
  type MkContent,
  MK_QUERY_KEY,
  type MkData,
  type MkStatus,
} from "@/lib/marketing/data";
import { Field, MkStatusPill, overdueText, personName, whenText } from "./parts";
import { confirmAction } from "@/components/ConfirmHost";

type Form = Required<
  Pick<
    MkContent,
    | "title"
    | "description"
    | "campaign_id"
    | "content_type"
    | "category"
    | "audience"
    | "objective"
    | "priority"
    | "publish_date"
    | "publish_time"
    | "time_zone"
    | "format"
    | "publish_url"
    | "caption"
    | "headline"
    | "hashtags"
    | "cta"
    | "brief"
    | "reference_links"
    | "creative_direction"
    | "assignee_id"
    | "reviewer_id"
    | "approver_id"
    | "due_date"
  >
>;

const EMPTY: Form = {
  title: "",
  description: "",
  campaign_id: null,
  content_type: "",
  category: "",
  audience: "",
  objective: "",
  priority: "medium",
  publish_date: null,
  publish_time: null,
  time_zone: "Australia/Sydney",
  format: "",
  publish_url: "",
  caption: "",
  headline: "",
  hashtags: "",
  cta: "",
  brief: "",
  reference_links: "",
  creative_direction: "",
  assignee_id: null,
  reviewer_id: null,
  approver_id: null,
  due_date: null,
};
const toForm = (c: MkContent): Form => {
  const f = { ...EMPTY };
  for (const k of Object.keys(EMPTY) as (keyof Form)[]) (f as Record<string, unknown>)[k] = c[k];
  f.publish_time = c.publish_time ? c.publish_time.slice(0, 5) : null;
  return f;
};

/** Runs a Marketing save and shows the outcome. Returns as soon as the database has accepted it; the data reloads
 *  in the background. `patch` changes the screen at once (undone if the save fails); `wait` waits for the reload
 *  (when the caller needs the new data straight after, e.g. to open what it just created). */
export function useMkRun() {
  const refresh = useMkRefresh();
  const qc = useQueryClient();
  return async (
    fn: () => Promise<unknown>,
    ok?: string,
    opts?: { patch?: (d: MkData) => MkData; wait?: boolean },
  ) => {
    const before = qc.getQueryData<MkData>(MK_QUERY_KEY);
    if (opts?.patch && before) {
      await qc.cancelQueries({ queryKey: MK_QUERY_KEY, exact: true });
      qc.setQueryData<MkData>(MK_QUERY_KEY, (d) => (d ? opts.patch!(d) : d));
    }
    try {
      await fn();
      if (ok) toast.success(ok);
      return true;
    } catch (e) {
      if (opts?.patch && before) qc.setQueryData(MK_QUERY_KEY, before);
      toast.error(friendlyError(e, "Couldn't save. Try again."));
      return false;
    } finally {
      if (opts?.wait) await refresh();
      else void refresh();
    }
  };
}

export function ContentPanel({
  d,
  id,
  defaults,
  onClose,
  onOpen,
}: {
  d: MkData;
  /** null: a new piece. */
  id: string | null;
  defaults?: Partial<Form>;
  onClose: () => void;
  /** After creating: switch to the new piece. */
  onOpen: (id: string) => void;
}) {
  const c = id ? (d.content.find((x) => x.id === id) ?? null) : null;
  const creating = !id;
  const editable = creating ? canCreate(d) : !!c && canEdit(d, c);
  const manager = d.level === "manager";
  const run = useMkRun();
  const [form, setForm] = useState<Form>(() =>
    c ? toForm(c) : { ...EMPTY, assignee_id: d.me, ...defaults },
  );
  const [platforms, setPlats] = useState<string[]>(() =>
    c ? (d.platformsOf.get(c.id) ?? []) : [],
  );
  const [collabs, setCollabs] = useState<string[]>(() =>
    c ? (d.collaboratorsOf.get(c.id) ?? []) : [],
  );
  const [busy, setBusy] = useState(false);
  // Someone else saved this piece while it had unsaved edits here: keep the edits, offer their version.
  const [stale, setStale] = useState(false);
  const refill = () => {
    if (!c) return;
    setForm(toForm(c));
    setPlats(d.platformsOf.get(c.id) ?? []);
    setCollabs(d.collaboratorsOf.get(c.id) ?? []);
    setStale(false);
  };
  const shownId = useRef(c?.id);
  const editingRef = useRef(false); // set below, once "changed" is known
  // Refill when another piece is opened, or when new values arrive and nothing here is unsaved.
  // Never overwrite edits someone is in the middle of: say so instead.
  useEffect(() => {
    if (!c) return;
    if (shownId.current !== c.id || !editingRef.current) {
      shownId.current = c.id;
      refill();
    } else setStale(true);
  }, [c?.id, c?.updated_at]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  // Optional fields: kept under "More details", opened when any of them has something in it.
  const OPTIONAL: (keyof Form)[] = [
    "campaign_id",
    "description",
    "headline",
    "hashtags",
    "cta",
    "brief",
    "creative_direction",
    "reference_links",
    "category",
    "format",
    "audience",
    "objective",
    "approver_id",
    "publish_url",
  ];
  const extras =
    OPTIONAL.filter((k) => !!form[k]).length +
    (form.priority !== "medium" ? 1 : 0) +
    (collabs.length ? 1 : 0);
  const [more, setMore] = useState(extras > 0);
  const people = d.people.filter((p) => p.active);
  const marketingIds = new Set(d.members.map((m) => m.person_id));
  const sortedPeople = [...people].sort(
    (a, b) =>
      Number(marketingIds.has(b.id)) - Number(marketingIds.has(a.id)) ||
      a.name.localeCompare(b.name),
  );
  const reviewers = people.filter((p) => {
    const m = d.members.find((x) => x.person_id === p.id);
    return m && (m.level === "manager" || m.level === "approver" || m.level === "member");
  });

  const dirty = useMemo(() => {
    if (!c) return true;
    const f0 = toForm(c);
    return (
      JSON.stringify(f0) !== JSON.stringify(form) ||
      JSON.stringify([...(d.platformsOf.get(c.id) ?? [])].sort()) !==
        JSON.stringify([...platforms].sort()) ||
      JSON.stringify([...(d.collaboratorsOf.get(c.id) ?? [])].sort()) !==
        JSON.stringify([...collabs].sort())
    );
  }, [c, form, platforms, collabs, d]);
  // Anything typed that isn't saved yet (for a new piece: anything typed at all).
  const blank = useRef(JSON.stringify(form));
  const changed = creating
    ? JSON.stringify(form) !== blank.current || platforms.length > 0 || collabs.length > 0
    : dirty;
  editingRef.current = editable && changed;
  const close = async () => {
    if (
      editable &&
      changed &&
      !(await confirmAction({
        title: "Discard your unsaved changes?",
        description: "What you've typed here hasn't been saved and will be lost.",
        confirm: "Discard changes",
        cancel: "Keep editing",
        destructive: true,
      }))
    )
      return;
    onClose();
  };

  /** Saves the form; true when it saved (or there was nothing to save). */
  async function save(): Promise<boolean> {
    if (!form.title.trim()) {
      toast.error("Give it a title.");
      return false;
    }
    setBusy(true);
    const input: ContentInput = {
      ...form,
      title: form.title.trim(),
      publish_time: form.publish_time || null,
    };
    if (creating) {
      let newId = "";
      const ok = await run(
        async () => {
          newId = await createContent(input, platforms);
          if (collabs.length) await setCollaborators(newId, collabs);
        },
        "Content created",
        { wait: true }, // it opens straight away, so it must be loaded
      );
      setBusy(false);
      if (ok && newId) onOpen(newId);
      return ok;
    }
    // Members can't change who it's assigned to or who reviews it: don't send those fields.
    const patch: ContentInput = { ...input };
    if (!manager) {
      delete patch.assignee_id;
      delete patch.reviewer_id;
      delete patch.approver_id;
    }
    const ok = await run(async () => {
      await updateContent(c!.id, patch);
      if (
        JSON.stringify([...(d.platformsOf.get(c!.id) ?? [])].sort()) !==
        JSON.stringify([...platforms].sort())
      )
        await setPlatforms(c!.id, platforms);
      if (
        manager &&
        JSON.stringify([...(d.collaboratorsOf.get(c!.id) ?? [])].sort()) !==
          JSON.stringify([...collabs].sort())
      )
        await setCollaborators(c!.id, collabs);
    }, "Saved");
    setBusy(false);
    if (ok) setStale(false);
    return ok;
  }

  const ro = !editable;
  // In review or approved: the copy and platforms are locked (the database enforces it too).
  const locked =
    !!c && ["internal_review", "approved", "scheduled", "published"].includes(c.status);
  const COPY: (keyof Form)[] = [
    "title",
    "description",
    "caption",
    "headline",
    "hashtags",
    "cta",
    "brief",
    "creative_direction",
    "reference_links",
    "content_type",
    "format",
  ];
  const lockedField = (k: keyof Form) => ro || (locked && COPY.includes(k));
  const input = (k: keyof Form, props: Record<string, unknown> = {}) => (
    <input
      id={`mk-${k}`}
      className={fieldClass}
      disabled={lockedField(k)}
      value={(form[k] as string | null) ?? ""}
      onChange={(e) =>
        set(
          k,
          (e.target.value ||
            (["campaign_id", "publish_date", "due_date", "publish_time"].includes(k)
              ? null
              : "")) as never,
        )
      }
      {...props}
    />
  );
  const area = (k: keyof Form, rows = 3, placeholder = "") => (
    <Textarea
      id={`mk-${k}`}
      rows={rows}
      disabled={lockedField(k)}
      placeholder={placeholder}
      value={(form[k] as string) ?? ""}
      onChange={(e) => set(k, e.target.value as never)}
      className="text-sm"
    />
  );
  const personSelect = (
    k: "assignee_id" | "reviewer_id" | "approver_id",
    list = sortedPeople,
    disabled = ro,
  ) => (
    <select
      id={`mk-${k}`}
      className={fieldClass}
      disabled={disabled}
      value={form[k] ?? ""}
      onChange={(e) => set(k, e.target.value || null)}
    >
      <option value="">{k === "assignee_id" ? "No one yet" : "None"}</option>
      {list.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
          {marketingIds.has(p.id) ? "" : " (not in Marketing)"}
        </option>
      ))}
    </select>
  );
  const late = c ? overdueText(c) : "";

  return (
    <Sheet open onOpenChange={(o) => !o && void close()}>
      <SheetContent className="cc-brand w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader className="text-left">
          <div className="flex flex-wrap items-center gap-2">
            {c && <MkStatusPill status={c.status} />}
            {c && c.revision > 0 && (
              <span className="text-xs text-muted-foreground">Revision {c.revision}</span>
            )}
            {late && (
              <span className="rounded-full bg-[var(--bb-orange-deep)] px-2 py-0.5 text-[11px] font-semibold text-white">
                {late}
              </span>
            )}
          </div>
          <SheetTitle className="text-xl">
            {creating ? "New content" : (c?.title ?? "Content not found")}
          </SheetTitle>
          <SheetDescription>
            {creating
              ? "Only the title is needed to start. Add the rest as it takes shape."
              : c
                ? `${whenText(c)} · created by ${c.created_by_label || "someone"} on ${fmtDate(c.created_at.slice(0, 10))}${ro ? " · view only" : ""}`
                : ""}
          </SheetDescription>
        </SheetHeader>

        {!creating && !c ? null : (
          <div className="space-y-6 px-4 pb-8">
            {stale && (
              <div
                role="status"
                className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"
              >
                <span className="min-w-0 flex-1">
                  Someone else saved changes to this while you were editing. Your edits are still
                  here: saving will replace theirs.
                </span>
                <Button size="sm" variant="outline" onClick={refill}>
                  Load their version
                </Button>
              </div>
            )}
            {c && <WorkflowBar d={d} c={c} flush={editable && dirty ? save : undefined} />}
            {locked && editable && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
                The copy and platforms are locked while it's in review or approved, so what goes out
                is what was approved. Dates and the live link can still change. To edit the copy,
                use "Change it (needs approval again)".
              </p>
            )}

            {/* What's needed to plan it and get it reviewed; everything else is under More details. */}
            <Group title="Essentials">
              <Field className="sm:col-span-2" label="Title" htmlFor="mk-title">
                {input("title", { maxLength: 200, autoFocus: creating })}
              </Field>
              <Field label="Content type" htmlFor="mk-content_type">
                {input("content_type", { list: "mk-types", maxLength: 60 })}
              </Field>
              <Field label="Assigned to" htmlFor="mk-assignee_id">
                {personSelect("assignee_id", sortedPeople, ro || (!creating && !manager))}
              </Field>
              <Field className="sm:col-span-2" label="Platforms">
                <div className="flex flex-wrap gap-1.5">
                  {d.platforms
                    .filter((p) => p.active || platforms.includes(p.id))
                    .map((p) => {
                      const on = platforms.includes(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          disabled={ro || locked}
                          aria-pressed={on}
                          onClick={() =>
                            setPlats((xs) => (on ? xs.filter((x) => x !== p.id) : [...xs, p.id]))
                          }
                          className={cn(
                            "h-8 rounded-full border px-3 text-sm transition",
                            on
                              ? "border-[var(--bb-blue)] bg-[var(--bb-blue)] text-white"
                              : "border-border bg-card hover:bg-accent",
                            ro && "opacity-70",
                          )}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                </div>
              </Field>
              <Field label="Publish date" htmlFor="mk-publish_date">
                {input("publish_date", { type: "date" })}
              </Field>
              <Field label="Publish time" htmlFor="mk-publish_time">
                <div className="flex gap-2">
                  {input("publish_time", { type: "time" })}
                  <select
                    aria-label="Time zone"
                    className={cn(fieldClass, "w-32")}
                    disabled={ro}
                    value={form.time_zone}
                    onChange={(e) => set("time_zone", e.target.value)}
                  >
                    {TIME_ZONES.map((z) => (
                      <option key={z} value={z}>
                        {TZ_LABEL[z]}
                      </option>
                    ))}
                  </select>
                </div>
              </Field>
              <Field label="Due date" htmlFor="mk-due_date">
                {input("due_date", { type: "date" })}
              </Field>
              <Field label="Reviewer" htmlFor="mk-reviewer_id">
                {personSelect("reviewer_id", reviewers, ro || (!creating && !manager))}
              </Field>
              <Field className="sm:col-span-2" label="Caption / post copy" htmlFor="mk-caption">
                {area("caption", 5)}
              </Field>
              {!creating && !manager && (
                <p className="text-xs text-muted-foreground sm:col-span-2">
                  Only Marketing managers change who it's assigned to or who reviews it.
                </p>
              )}
            </Group>

            <details
              open={more}
              onToggle={(e) => setMore((e.target as HTMLDetailsElement).open)}
              className="rounded-xl border border-border px-3 py-2"
            >
              <summary className="cursor-pointer select-none py-1 text-sm font-semibold">
                More details (optional)
                {!more && extras > 0 && (
                  <span className="ml-2 font-normal text-muted-foreground">{extras} filled in</span>
                )}
              </summary>
              <div className="mt-3 grid grid-cols-1 gap-3 pb-2 sm:grid-cols-2">
                <Field label="Campaign" htmlFor="mk-campaign_id">
                  <select
                    id="mk-campaign_id"
                    className={fieldClass}
                    disabled={ro}
                    value={form.campaign_id ?? ""}
                    onChange={(e) => set("campaign_id", e.target.value || null)}
                  >
                    <option value="">No campaign</option>
                    {d.campaigns
                      .filter((x) => x.status !== "archived" || x.id === form.campaign_id)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                  </select>
                </Field>
                <Field label="Priority" htmlFor="mk-priority">
                  <select
                    id="mk-priority"
                    className={fieldClass}
                    disabled={ro}
                    value={form.priority}
                    onChange={(e) => set("priority", e.target.value as Form["priority"])}
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field className="sm:col-span-2" label="Description" htmlFor="mk-description">
                  {area("description", 2)}
                </Field>
                <Field className="sm:col-span-2" label="Headline" htmlFor="mk-headline">
                  {input("headline", { maxLength: 300 })}
                </Field>
                <Field label="Hashtags" htmlFor="mk-hashtags">
                  {input("hashtags", { maxLength: 1000, placeholder: "#businessblueprint" })}
                </Field>
                <Field label="Call to action" htmlFor="mk-cta">
                  {input("cta", { maxLength: 300, placeholder: "Register now" })}
                </Field>
                <Field className="sm:col-span-2" label="Brief" htmlFor="mk-brief">
                  {area("brief", 3)}
                </Field>
                <Field
                  className="sm:col-span-2"
                  label="Creative direction"
                  htmlFor="mk-creative_direction"
                >
                  {area("creative_direction", 2)}
                </Field>
                <Field
                  className="sm:col-span-2"
                  label="Reference links (one per line)"
                  htmlFor="mk-reference_links"
                >
                  {area("reference_links", 2, "https://…")}
                </Field>
                <Field label="Category" htmlFor="mk-category">
                  {input("category", { list: "mk-cats", maxLength: 60 })}
                </Field>
                <Field label="Format" htmlFor="mk-format">
                  {input("format", { list: "mk-formats", maxLength: 60 })}
                </Field>
                <Field label="Target audience" htmlFor="mk-audience">
                  {input("audience", { maxLength: 500 })}
                </Field>
                <Field label="Marketing objective" htmlFor="mk-objective">
                  {input("objective", { maxLength: 1000 })}
                </Field>
                <Field label="Approver" htmlFor="mk-approver_id">
                  {personSelect("approver_id", reviewers, ro || (!creating && !manager))}
                </Field>
                <Field label="Publishing link (once it's live)" htmlFor="mk-publish_url">
                  {input("publish_url", { type: "url", placeholder: "https://", maxLength: 2000 })}
                </Field>
                <Field className="sm:col-span-2" label="Collaborators">
                  <div className="flex flex-wrap gap-1.5">
                    {sortedPeople
                      .filter((p) => marketingIds.has(p.id) || collabs.includes(p.id))
                      .map((p) => {
                        const on = collabs.includes(p.id);
                        const can = editable && (creating || manager);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            disabled={!can}
                            aria-pressed={on}
                            onClick={() =>
                              setCollabs((xs) =>
                                on ? xs.filter((x) => x !== p.id) : [...xs, p.id],
                              )
                            }
                            className={cn(
                              "h-8 rounded-full border px-3 text-sm",
                              on
                                ? "border-[var(--bb-aqua)] bg-[var(--bb-aqua)]/15 font-semibold"
                                : "border-border bg-card",
                              !can && "opacity-70",
                            )}
                          >
                            {p.name.split(" ")[0]}
                          </button>
                        );
                      })}
                  </div>
                </Field>
              </div>
            </details>

            {editable && (
              <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center gap-2 border-t border-border bg-card/95 px-4 py-3 backdrop-blur">
                <Button onClick={() => void save()} disabled={busy || (!creating && !dirty)}>
                  {creating ? "Create content" : busy ? "Saving…" : "Save changes"}
                </Button>
                {!creating && dirty && (
                  <span className="text-xs text-muted-foreground">Unsaved changes</span>
                )}
                <Button variant="ghost" onClick={() => void close()}>
                  Close
                </Button>
              </div>
            )}

            {c && <Attachments d={d} c={c} editable={editable} />}
            {c && <ReviewHistory d={d} c={c} />}
            {c && <Comments d={d} c={c} />}
            {c && <Activity c={c} />}
          </div>
        )}
        <datalist id="mk-types">
          {CONTENT_TYPES.map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
        <datalist id="mk-cats">
          {CATEGORIES.map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
        <datalist id="mk-formats">
          {FORMATS.map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
      </SheetContent>
    </Sheet>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{children}</div>
    </section>
  );
}

/** The workflow buttons this person can use on this piece, right now. */
function WorkflowBar({
  d,
  c,
  flush,
}: {
  d: MkData;
  c: MkContent;
  /** Unsaved edits in the form: save them before changing the stage, so they aren't lost. */
  flush?: () => Promise<boolean>;
}) {
  const run = useMkRun();
  const edit = canEdit(d, c);
  const rev = canReview(d, c);
  const manager = d.level === "manager";
  const [mode, setMode] = useState<null | "submit" | "revisions" | "approve" | "publish">(null);
  const [text, setText] = useState("");
  const [url, setUrl] = useState(c.publish_url);
  const [when, setWhen] = useState("");
  const go = async (fn: () => Promise<unknown>, ok: string) => {
    if (flush && !(await flush())) return;
    if (await run(fn, ok)) {
      setMode(null);
      setText("");
    }
  };
  const planning = PLANNING.includes(c.status) || c.status === "revisions_required";
  const own = c.assignee_id === d.me;
  const buttons: React.ReactNode[] = [];
  if (edit && planning) {
    buttons.push(
      <select
        key="move"
        aria-label="Move to stage"
        className={cn(fieldClass, "h-8 w-auto")}
        value=""
        onChange={(e) =>
          e.target.value &&
          void go(
            () => setStatus(c.id, e.target.value as MkStatus),
            `Moved to ${statusOf(e.target.value).label}`,
          )
        }
      >
        <option value="">Move to…</option>
        {PLANNING.filter((s) => s !== c.status).map((s) => (
          <option key={s} value={s}>
            {statusOf(s).label}
          </option>
        ))}
      </select>,
      <Button key="submit" size="sm" onClick={() => setMode("submit")}>
        Submit for review
      </Button>,
    );
  }
  if (rev && c.status === "internal_review") {
    if (!(own && !manager))
      buttons.push(
        <Button key="approve" size="sm" onClick={() => setMode("approve")}>
          Approve
        </Button>,
      );
    buttons.push(
      <Button key="rev" size="sm" variant="outline" onClick={() => setMode("revisions")}>
        Request revisions
      </Button>,
    );
  }
  if (edit && c.status === "approved")
    buttons.push(
      <Button
        key="sched"
        size="sm"
        onClick={() => void go(() => setStatus(c.id, "scheduled"), "Scheduled")}
      >
        Mark scheduled
      </Button>,
    );
  if (edit && c.status === "scheduled")
    buttons.push(
      <Button
        key="unsched"
        size="sm"
        variant="outline"
        onClick={() => void go(() => setStatus(c.id, "approved"), "Back to approved")}
      >
        Not scheduled yet
      </Button>,
    );
  if (edit && (c.status === "approved" || c.status === "scheduled")) {
    buttons.push(
      <Button key="pub" size="sm" onClick={() => setMode("publish")}>
        Mark as published
      </Button>,
    );
    buttons.push(
      <Button
        key="back"
        size="sm"
        variant="ghost"
        onClick={() =>
          void go(
            () => setStatus(c.id, "in_production"),
            "Back in production: it will need approval again",
          )
        }
      >
        Change it (needs approval again)
      </Button>,
    );
  }
  if (manager && c.status === "published")
    buttons.push(
      <Button
        key="unpub"
        size="sm"
        variant="outline"
        onClick={() => void go(() => setStatus(c.id, "scheduled"), "Back to scheduled")}
      >
        Undo published
      </Button>,
    );
  if (manager && c.status !== "archived")
    buttons.push(
      <Button
        key="arch"
        size="sm"
        variant="ghost"
        onClick={async () => {
          if (
            await confirmAction({
              title: `Archive "${c.title}"?`,
              description:
                "It leaves the calendar and every list. A manager can restore it from Archived.",
              confirm: "Archive",
            })
          )
            void go(() => archive(c.id), "Archived");
        }}
      >
        Archive
      </Button>,
    );
  if (manager && c.status === "archived")
    buttons.push(
      <Button
        key="restore"
        size="sm"
        variant="outline"
        onClick={() => void go(() => archive(c.id, true), "Restored")}
      >
        Restore
      </Button>,
    );

  return (
    <div className="rounded-xl border border-border bg-muted/40 p-3">
      <div className="flex flex-wrap items-center gap-2">
        {buttons.length ? (
          buttons
        ) : (
          <span className="text-sm text-muted-foreground">
            {c.status === "internal_review"
              ? "Waiting for review."
              : c.status === "published"
                ? `Published ${c.published_at ? fmtTime(c.published_at) : ""}.`
                : "Nothing for you to do here right now."}
          </span>
        )}
        {own && !manager && c.status === "internal_review" && rev && (
          <span className="text-xs text-muted-foreground">
            Someone else approves your own content.
          </span>
        )}
      </div>
      {mode && (
        <div className="mt-3 space-y-2">
          {mode === "publish" ? (
            <>
              <Field label="Live link (optional)" htmlFor="mk-pub-url">
                <input
                  id="mk-pub-url"
                  type="url"
                  className={fieldClass}
                  value={url}
                  placeholder="https://"
                  onChange={(e) => setUrl(e.target.value)}
                />
              </Field>
              <Field label="When it went out (blank: now)" htmlFor="mk-pub-at">
                <input
                  id="mk-pub-at"
                  type="datetime-local"
                  className={fieldClass}
                  value={when}
                  onChange={(e) => setWhen(e.target.value)}
                />
              </Field>
            </>
          ) : (
            <Textarea
              aria-label="Note"
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={
                mode === "revisions"
                  ? "What needs to change? (required)"
                  : mode === "approve"
                    ? "Feedback (optional)"
                    : "A note for the reviewer (optional)"
              }
            />
          )}
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={() => {
                if (mode === "submit")
                  void go(() => submitForReview(c.id, text), "Submitted for review");
                if (mode === "approve") void go(() => review(c.id, "approved", text), "Approved");
                if (mode === "revisions") {
                  if (!text.trim()) return toast.error("Say what needs to change.");
                  void go(() => review(c.id, "revisions", text), "Revisions requested");
                }
                if (mode === "publish")
                  void go(
                    () => publish(c.id, url, when ? new Date(when).toISOString() : null),
                    "Marked as published",
                  );
              }}
            >
              {mode === "submit"
                ? "Submit"
                : mode === "approve"
                  ? "Approve"
                  : mode === "revisions"
                    ? "Request revisions"
                    : "Mark as published"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setMode(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function Attachments({ d, c, editable }: { d: MkData; c: MkContent; editable: boolean }) {
  const run = useMkRun();
  const items = d.attachments.filter((a) => a.content_id === c.id);
  const [link, setLink] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  // Private files open through short-lived signed links, fetched when the panel opens.
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    for (const a of items) {
      if (a.kind === "file" && a.file_path && !urls[a.id]) {
        fileUrl(a.file_path)
          .then((u) => live && setUrls((p) => ({ ...p, [a.id]: u })))
          .catch(() => {});
      }
    }
    return () => {
      live = false;
    };
  }, [items.map((a) => a.id).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const isImage = (a: (typeof items)[number]) =>
    a.kind === "file" && !!a.file_type?.startsWith("image/") && !!urls[a.id];
  const mine = (a: (typeof items)[number]) =>
    d.level === "manager" || (a.added_by === d.me && editable);
  return (
    <section>
      <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
        <Paperclip className="size-4" /> Files and links ({items.length})
      </h3>
      {items.length > 0 && (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {items.map((a) => (
            <li
              key={a.id}
              className="flex min-w-0 items-center gap-2 rounded-lg border border-border p-2"
            >
              {isImage(a) ? (
                <img src={urls[a.id]} alt="" className="size-12 shrink-0 rounded object-cover" />
              ) : a.kind === "link" ? (
                <Link2 className="size-5 shrink-0 text-muted-foreground" />
              ) : (
                <FileText className="size-5 shrink-0 text-muted-foreground" />
              )}
              <div className="min-w-0 flex-1">
                <a
                  href={a.kind === "link" ? a.url! : (urls[a.id] ?? "#")}
                  target="_blank"
                  rel="noreferrer"
                  className="block truncate text-sm font-medium text-primary hover:underline"
                >
                  {a.name}
                </a>
                <div className="truncate text-xs text-muted-foreground">
                  {a.by_label} · {fmtDate(a.at.slice(0, 10))}
                  {a.file_size ? ` · ${(a.file_size / 1048576).toFixed(1)} MB` : ""}
                </div>
              </div>
              {mine(a) && (
                <button
                  type="button"
                  aria-label={`Remove ${a.name}`}
                  className="rounded p-1 text-muted-foreground hover:text-destructive"
                  onClick={async () => {
                    if (
                      await confirmAction({
                        title: `Remove "${a.name}"?`,
                        description: "It's removed from this piece for everyone.",
                        confirm: "Remove",
                        destructive: true,
                      })
                    )
                      void run(() => removeAttachment(a), "Removed");
                  }}
                >
                  <Trash2 className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {editable && (
        <div className="mt-2 space-y-2">
          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm hover:bg-accent">
            <Paperclip className="size-4" /> {busy ? "Uploading…" : "Upload files"}
            <input
              type="file"
              multiple
              className="sr-only"
              disabled={busy}
              accept="image/*,video/*,application/pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.psd,.ai,.fig,.sketch,.zip,.txt,.csv"
              onChange={async (e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = "";
                if (!files.length) return;
                setBusy(true);
                await run(
                  async () => {
                    for (const f of files) await uploadFile(c.id, f);
                  },
                  files.length === 1 ? "File added" : `${files.length} files added`,
                );
                setBusy(false);
              }}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              aria-label="Link"
              className={cn(fieldClass, "min-w-0 flex-[2_1_200px]")}
              placeholder="https://drive.google.com/…"
              value={link}
              onChange={(e) => setLink(e.target.value)}
            />
            <input
              aria-label="Link name"
              className={cn(fieldClass, "min-w-0 flex-[1_1_140px]")}
              placeholder="Name (optional)"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <Button
              size="sm"
              variant="outline"
              disabled={!/^https?:\/\//i.test(link.trim())}
              onClick={() =>
                void run(async () => {
                  await addLink(c.id, name.trim(), link.trim());
                  setLink("");
                  setName("");
                }, "Link added")
              }
            >
              Add link
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Images, videos, documents and design files up to 50 MB. Share bigger videos as a link.
          </p>
        </div>
      )}
    </section>
  );
}

function ReviewHistory({ d, c }: { d: MkData; c: MkContent }) {
  const items = d.approvals
    .filter((a) => a.content_id === c.id)
    .slice()
    .reverse();
  if (!items.length) return null;
  const label = {
    submitted: "Submitted for review",
    approved: "Approved",
    revisions: "Revisions requested",
  } as const;
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold">Review history</h3>
      <ol className="space-y-2">
        {items.map((a) => (
          <li
            key={a.id}
            className={cn(
              "rounded-lg border-l-4 bg-muted/40 px-3 py-2 text-sm",
              a.action === "approved"
                ? "border-emerald-500"
                : a.action === "revisions"
                  ? "border-[var(--bb-orange-deep)]"
                  : "border-amber-400",
            )}
          >
            <div className="font-medium">
              {label[a.action]} · revision {a.revision}
            </div>
            <div className="text-xs text-muted-foreground">
              {a.by_label} · {fmtTime(a.at)}
            </div>
            {a.feedback && <p className="mt-1 whitespace-pre-wrap">{a.feedback}</p>}
          </li>
        ))}
      </ol>
      {(c.reviewer_id || c.approver_id) && (
        <p className="mt-2 text-xs text-muted-foreground">
          Reviewer: {personName(d, c.reviewer_id) ?? "none"} · Approver:{" "}
          {personName(d, c.approver_id) ?? "none"}
        </p>
      )}
    </section>
  );
}

function Comments({ d, c }: { d: MkData; c: MkContent }) {
  const run = useMkRun();
  const [text, setText] = useState("");
  const items = d.comments.filter((x) => x.content_id === c.id);
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold">Comments ({items.length})</h3>
      <ul className="space-y-2">
        {items.map((x) => (
          <li key={x.id} className="rounded-lg bg-muted/40 px-3 py-2 text-sm">
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                {x.by_label} · {fmtTime(x.at)}
              </span>
              {(d.level === "manager" || x.person_id === d.me) && (
                <button
                  type="button"
                  className="hover:text-destructive"
                  onClick={async () => {
                    if (
                      await confirmAction({
                        title: "Delete this comment?",
                        description: "It can't be brought back.",
                        confirm: "Delete comment",
                        destructive: true,
                      })
                    )
                      void run(() => removeComment(x.id), "Comment deleted");
                  }}
                >
                  Delete
                </button>
              )}
            </div>
            <p className="mt-0.5 whitespace-pre-wrap">{x.text}</p>
          </li>
        ))}
      </ul>
      {d.me && (
        <div className="mt-2 flex gap-2">
          <Textarea
            aria-label="Add a comment"
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Add a comment"
            className="text-sm"
          />
          <Button
            size="sm"
            className="self-end"
            disabled={!text.trim()}
            onClick={() =>
              void run(async () => {
                await addComment(c.id, d.me!, text);
                setText("");
              }, "Comment added")
            }
          >
            Add
          </Button>
        </div>
      )}
    </section>
  );
}

function Activity({ c }: { c: MkContent }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<MkActivity[] | null>(null);
  useEffect(() => {
    if (open)
      loadActivity(c.id)
        .then(setItems)
        .catch(() => setItems([]));
  }, [open, c.id, c.updated_at]);
  const show = (v: string | null, field: string | null) =>
    v == null
      ? ""
      : field === "status"
        ? statusOf(v).label
        : field === "caption"
          ? `"${v.slice(0, 60)}${v.length > 60 ? "…" : ""}"`
          : v;
  return (
    <section>
      <button
        type="button"
        className="text-sm font-semibold hover:underline"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        {open ? "▾" : "▸"} Activity and status history
      </button>
      {open && (
        <ul className="mt-2 space-y-1 text-xs">
          {(items ?? []).map((a) => (
            <li key={a.id} className="text-muted-foreground">
              <span className="text-foreground">{fmtTime(a.at)}</span> · {a.by_label}: {a.action}
              {a.field && a.action !== "created" ? ` ${a.field}` : ""}
              {a.old_value || a.new_value
                ? `: ${show(a.old_value, a.field) || "—"} → ${show(a.new_value, a.field) || "—"}`
                : (a.new_value ?? "")}
            </li>
          ))}
          {items && !items.length && <li className="text-muted-foreground">Nothing yet.</li>}
          {!items && <li className="text-muted-foreground">Loading…</li>}
        </ul>
      )}
    </section>
  );
}
