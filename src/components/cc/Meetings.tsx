// Meetings: upload a transcript, get suggested tasks back (n8n AI agent), review them and create the tasks.
// Admins (Plan › Meetings): team meetings, tasks for anyone. Team members (My work › Meetings, `mine`): their own
// meetings only, and tasks only for themselves.

import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { fmtDate, today } from "@/lib/cc/dates";
import { PRIORITIES, PRIORITY_LABEL } from "@/lib/cc/types";
import {
  MEETINGS_QUERY_KEY,
  addMeeting,
  createMeetingTasks,
  deleteMeeting,
  retryMeeting,
  useMeetings,
  type Meeting,
  type Suggestion,
} from "@/lib/cc/meetings";
import { TRANSCRIPT_ACCEPT, transcriptText } from "@/lib/cc/transcript-text";
import {
  Avatar,
  Card,
  Empty,
  Label,
  LoadingPage,
  Pill,
  Section,
  compactFieldClass,
  fieldClass,
} from "./bits";
import { PageHero } from "./Hero";
import { useCc, useRun } from "./context";

const STATUS: Record<Meeting["status"], [string, string]> = {
  processing: ["Reading the transcript…", "cc-tone-info"],
  ready: ["Tasks to review", "cc-tone-warn"],
  failed: ["Couldn't read it", "cc-tone-bad"],
  done: ["Tasks created", "cc-tone-done"],
};

function useMeetingsRun() {
  const run = useRun();
  const qc = useQueryClient();
  return (fn: () => Promise<unknown>, success?: string) =>
    run(fn, success).then(async (ok) => {
      await qc.invalidateQueries({ queryKey: MEETINGS_QUERY_KEY });
      return ok;
    });
}

export function MeetingsView({ mine = false }: { mine?: boolean }) {
  const { m } = useCc();
  const q = useMeetings();
  const [selected, setSelected] = useState<string | null>(null);
  if (q.isLoading) return <LoadingPage />;
  const { ready = true, meetings: all = [] } = q.data ?? {};
  // Your own meetings in "mine"; an admin's page lists every meeting.
  const meetings = mine
    ? all.filter((x) => x.scope === "self" && x.owner_person === m.data.myPersonId)
    : all;
  const current = meetings.find((x) => x.id === selected) ?? meetings[0] ?? null;
  return (
    <div>
      {mine ? (
        <p className="mb-4 rounded-2xl bg-card px-4 py-3 text-sm text-muted-foreground shadow-[0_10px_30px_rgba(0,37,76,0.08)]">
          Upload a transcript of a meeting you were in. The AI picks out what you agreed to do, and
          you choose which ones become tasks in your worklist. Only you (and the admins) can see
          your transcripts.
        </p>
      ) : (
        <PageHero
          title="Meetings"
          sub={
            <span className="block max-w-3xl">
              Upload a meeting transcript and the AI suggests the follow-up tasks and who should do
              them. Check them, adjust, then create the tasks. Each person sees just their own task
              and the line it came from. Team members' own meetings show here too, marked "Own
              meeting".
            </span>
          }
        />
      )}
      {!ready && (
        <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Meetings need the database update (20261211_01_cc_meeting_transcripts.sql) before
          transcripts can be uploaded.
        </p>
      )}
      <Upload onAdded={setSelected} mine={mine} />
      {meetings.length ? (
        <div className="mt-6 grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)] [&>*]:min-w-0">
          <nav
            aria-label="Meetings"
            className="rounded-2xl bg-card p-2 shadow-[0_10px_30px_rgba(0,37,76,0.08)] lg:self-start"
          >
            <ul className="space-y-0.5">
              {meetings.map((mt) => {
                const [label, tone] = STATUS[mt.status];
                const open = (mt.suggestions ?? []).filter((s) => !s.task_id && !s.skipped).length;
                return (
                  <li key={mt.id}>
                    <button
                      type="button"
                      onClick={() => setSelected(mt.id)}
                      aria-current={current?.id === mt.id ? "page" : undefined}
                      className={cn(
                        "w-full rounded-lg px-3 py-2 text-left transition-colors",
                        current?.id === mt.id ? "bg-[#E8F3FB]" : "hover:bg-muted",
                      )}
                    >
                      <div className="truncate text-sm font-medium">{mt.title}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                        {fmtDate(mt.meeting_date)}
                        {!mine && mt.scope === "self" && (
                          <Pill className="border border-border text-muted-foreground">
                            Own meeting
                          </Pill>
                        )}
                        <Pill className={tone}>
                          {mt.status === "ready" && open ? `${open} to review` : label}
                        </Pill>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
          {current && (
            <MeetingDetail
              key={`${current.id}-${current.status}-${current.processed_at ?? ""}`}
              meeting={current}
              onDeleted={() => setSelected(null)}
            />
          )}
        </div>
      ) : (
        ready && (
          <Empty>
            {mine
              ? "No meetings yet. Upload a transcript to find your action items."
              : "No meetings yet. Upload a transcript to get started."}
          </Empty>
        )
      )}
    </div>
  );
}

/* ---------- Upload ---------- */

function Upload({ onAdded, mine }: { onAdded: (id: string) => void; mine: boolean }) {
  const { actor, m } = useCc();
  const run = useMeetingsRun();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(today());
  const [busy, setBusy] = useState(false);
  const [inputKey, setInputKey] = useState(0);
  return (
    <Card>
      <form
        className="grid gap-3 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_10rem_auto] md:items-end"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!file) return toast.error("Choose a transcript file");
          if (!title.trim()) return toast.error("Give the meeting a name");
          setBusy(true);
          let transcript: string;
          try {
            transcript = await transcriptText(file);
          } catch (err) {
            setBusy(false);
            return toast.error(err instanceof Error ? err.message : "Couldn't read that file.");
          }
          let id = "";
          let sendError: string | null = null;
          const ok = await run(async () => {
            ({ id, sendError } = await addMeeting(
              actor,
              {
                title: title.trim().slice(0, 200),
                meeting_date: date,
                file_name: file.name,
                transcript,
              },
              { scope: mine ? "self" : "team", ownerPerson: m.data.myPersonId },
            ));
          });
          if (ok)
            if (sendError) toast.error(`Saved, but it couldn't be sent: ${sendError}`);
            else toast.success("Transcript sent. Suggested tasks usually arrive within a minute.");
          setBusy(false);
          if (ok) {
            setFile(null);
            setTitle("");
            setInputKey((k) => k + 1);
            onAdded(id);
          }
        }}
      >
        <div>
          <Label htmlFor="mt-file">Transcript (.txt, .vtt, .srt, .docx or .pdf)</Label>
          <input
            key={inputKey}
            id="mt-file"
            type="file"
            accept={TRANSCRIPT_ACCEPT}
            className={cn(
              fieldClass,
              "py-1.5 file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-2 file:py-0.5 file:text-sm",
            )}
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setFile(f);
              if (f && !title)
                setTitle(
                  f.name
                    .replace(/\.[^.]+$/, "")
                    .replace(/[_-]+/g, " ")
                    .trim(),
                );
            }}
          />
        </div>
        <div>
          <Label htmlFor="mt-title">Meeting</Label>
          <input
            id="mt-title"
            className={fieldClass}
            value={title}
            maxLength={200}
            placeholder="e.g. Monday ops sync"
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="mt-date">Date</Label>
          <input
            id="mt-date"
            type="date"
            className={fieldClass}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        <Button type="submit" disabled={busy}>
          {busy ? "Reading…" : "Upload & suggest tasks"}
        </Button>
      </form>
    </Card>
  );
}

/* ---------- One meeting ---------- */

function MeetingDetail({ meeting, onDeleted }: { meeting: Meeting; onDeleted: () => void }) {
  const { m, actor } = useCc();
  // Someone's own meeting: every task is for them, so there's no one to choose.
  const own = meeting.scope === "self";
  const owner = m.person(meeting.owner_person ?? null);
  const run = useMeetingsRun();
  const [items, setItems] = useState<Suggestion[]>(() =>
    (meeting.suggestions ?? []).map((s) => ({ ...s })),
  );
  const [chosen, setChosen] = useState<boolean[]>(() =>
    (meeting.suggestions ?? []).map((s) => !s.task_id && !s.skipped),
  );
  const [waitedLong, setWaitedLong] = useState(false);
  useEffect(() => {
    if (meeting.status !== "processing" || !meeting.sent_at) return;
    const left = new Date(meeting.sent_at).getTime() + 5 * 60_000 - Date.now();
    if (left <= 0) return setWaitedLong(true);
    const t = setTimeout(() => setWaitedLong(true), left);
    return () => clearTimeout(t);
  }, [meeting.status, meeting.sent_at]);
  const people = useMemo(
    () => [...m.people].sort((a, b) => a.name.localeCompare(b.name)),
    [m.people],
  );
  const pending = items.map((s, i) => !s.task_id && !s.skipped && chosen[i]);
  const toCreate = pending.filter(Boolean).length;
  const set = (i: number, patch: Partial<Suggestion>) =>
    setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const [label, tone] = STATUS[meeting.status];

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-xl font-semibold">{meeting.title}</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {fmtDate(meeting.meeting_date)} · {meeting.file_name || "transcript"} · uploaded by{" "}
              {meeting.created_by}
            </p>
          </div>
          <Pill className={tone}>{label}</Pill>
        </div>
        {meeting.summary && <p className="mt-3 max-w-3xl text-sm">{meeting.summary}</p>}
        {meeting.status === "processing" && (
          <p className="mt-3 text-sm text-muted-foreground">
            {waitedLong
              ? "This is taking longer than usual. Check that the n8n workflow is active, then ask again."
              : "The AI is reading the transcript. This page updates by itself when the suggestions arrive."}
          </p>
        )}
        {meeting.status === "failed" && (
          <p className="mt-3 text-sm text-[var(--bb-bad-ink)]">{meeting.error}</p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          {(meeting.status === "failed" ||
            (meeting.status === "processing" && waitedLong) ||
            meeting.status === "ready") && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                if (
                  meeting.status === "ready" &&
                  !window.confirm(
                    "Ask the AI again? The current suggestions are replaced (tasks already created stay).",
                  )
                )
                  return;
                void run(() => retryMeeting(meeting.id), "Sent again");
              }}
            >
              Ask again
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              if (
                !window.confirm(
                  "Delete this meeting and its transcript? Tasks already created stay.",
                )
              )
                return;
              void run(() => deleteMeeting(meeting.id), "Meeting deleted").then(
                (ok) => ok && onDeleted(),
              );
            }}
          >
            Delete meeting
          </Button>
        </div>
      </Card>

      {(meeting.status === "ready" || meeting.status === "done") && (
        <Section
          title="Suggested tasks"
          count={items.length}
          description={
            own
              ? `Untick anything that isn't needed. Change the wording, due date or priority before creating. Every task goes to ${owner?.name ?? "the person who uploaded the meeting"}.`
              : "Untick anything that isn't needed. Change the wording, who it goes to, the due date or priority before creating."
          }
        >
          {!items.length ? (
            <Empty>The AI didn't find any action items in this meeting.</Empty>
          ) : (
            <ol className="cc-tasklist divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {items.map((s, i) => {
                const done = !!s.task_id;
                const person = m.person(s.person_id);
                return (
                  <li key={i} className={cn("p-3", (done || s.skipped) && "bg-muted/40")}>
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        className="mt-2.5 size-4 shrink-0 accent-[var(--bb-blue)]"
                        aria-label={`Create "${s.title}"`}
                        checked={done || (!s.skipped && chosen[i])}
                        disabled={done}
                        onChange={(e) => {
                          setChosen((c) => c.map((x, j) => (j === i ? e.target.checked : x)));
                          if (s.skipped && e.target.checked) set(i, { skipped: false });
                        }}
                      />
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            aria-label="Task"
                            className={cn(fieldClass, "min-w-0 flex-1 basis-64 font-medium")}
                            value={s.title}
                            maxLength={300}
                            disabled={done}
                            onChange={(e) => set(i, { title: e.target.value })}
                          />
                          {done && <Pill className="cc-tone-done">Task created</Pill>}
                          {s.skipped && !done && (
                            <Pill className="bg-muted text-muted-foreground">Skipped</Pill>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {own ? (
                            <span className="inline-flex items-center gap-1.5 text-sm">
                              <Avatar name={owner?.name} size={22} />
                              {owner ? `For ${owner.name}` : "For you"}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5">
                              <Avatar name={person?.name} size={22} />
                              <select
                                aria-label="Assign to"
                                className={cn(compactFieldClass, "max-w-[14rem]")}
                                value={s.person_id ?? ""}
                                disabled={done}
                                onChange={(e) => set(i, { person_id: e.target.value || null })}
                              >
                                <option value="">Unassigned</option>
                                {people.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name}
                                  </option>
                                ))}
                              </select>
                            </span>
                          )}
                          <input
                            type="date"
                            aria-label="Due"
                            className={compactFieldClass}
                            value={s.due ?? ""}
                            disabled={done}
                            onChange={(e) => set(i, { due: e.target.value || null })}
                          />
                          <select
                            aria-label="Priority"
                            className={compactFieldClass}
                            value={s.priority}
                            disabled={done}
                            onChange={(e) =>
                              set(i, { priority: e.target.value as Suggestion["priority"] })
                            }
                          >
                            {PRIORITIES.map((p) => (
                              <option key={p} value={p}>
                                {PRIORITY_LABEL[p]}
                              </option>
                            ))}
                          </select>
                          {!own && !s.person_id && s.owner_hint && (
                            <span className="text-xs text-[var(--bb-warn-ink)]">
                              Said in the meeting: {s.owner_hint}
                            </span>
                          )}
                        </div>
                        <Textarea
                          aria-label="Details"
                          rows={2}
                          value={s.details}
                          maxLength={4000}
                          disabled={done}
                          onChange={(e) => set(i, { details: e.target.value })}
                        />
                        {s.quote && (
                          <p className="border-l-2 border-[var(--bb-aqua)] pl-2 text-xs italic text-muted-foreground">
                            "{s.quote}"
                          </p>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
          {items.some((s) => !s.task_id && !s.skipped) && (
            <div className="sticky bottom-3 z-20 mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card/95 p-3 shadow-[0_10px_30px_rgba(0,37,76,0.15)] backdrop-blur">
              <span className="text-sm text-muted-foreground">
                {toCreate} of {items.filter((s) => !s.task_id).length} selected
                {!own && items.some((s, i) => pending[i] && !s.person_id)
                  ? " · some have no one assigned"
                  : ""}
              </span>
              <Button
                size="sm"
                className="ml-auto"
                disabled={!toCreate || items.some((s, i) => pending[i] && !s.title.trim())}
                onClick={() =>
                  void run(
                    () => createMeetingTasks(actor, meeting, items, chosen, m.data.myPersonId),
                    `${toCreate} task${toCreate === 1 ? "" : "s"} created`,
                  )
                }
              >
                Create {toCreate} task{toCreate === 1 ? "" : "s"}
              </Button>
            </div>
          )}
        </Section>
      )}
    </div>
  );
}
