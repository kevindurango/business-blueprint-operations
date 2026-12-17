import { friendlyError } from "@/lib/friendly-error";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import type { CalendarEvent } from "@/lib/events";
import { TEAM_TYPES, teamKindOf, type TeamKind } from "@/lib/calendar-views";
import { teamEntrySchema } from "@/lib/team-entry-schema";
import { getTeamDirectoryFn, saveTeamEntryFn } from "@/lib/team-calendar.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { fmtDay, leavePreview, leaveYearLabel, type LeavePreview } from "@/lib/leave";

export function TeamEntryDialog({ date, event, rangeEnd, admin, userId, userName, onClose, onSaved }: {
  date: string; event: CalendarEvent | null; rangeEnd?: string; admin: boolean; userId: string;
  userName: string; onClose: () => void; onSaved: () => Promise<void>;
}) {
  const [kind, setKind] = useState<TeamKind>(event ? teamKindOf(event) ?? "travel" : "leave");
  const [name, setName] = useState(event?.personName || event?.title || userName);
  const [owner, setOwner] = useState(event?.ownerId ?? userId);
  const [start, setStart] = useState(event?.date ?? date);
  const [end, setEnd] = useState(rangeEnd ?? event?.endDate ?? date);
  const [note, setNote] = useState(event?.description ?? "");
  const [location, setLocation] = useState(event?.location ?? "");
  const [directory, setDirectory] = useState<{ user_id: string; display_name: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Leave: working days, unpaid / paid split and any conference blackout, from the database.
  const [preview, setPreview] = useState<LeavePreview | null>(null);
  useEffect(() => {
    if (kind !== "leave" || !start || !end || end < start) return setPreview(null);
    let live = true;
    const t = setTimeout(() => {
      leavePreview(admin ? owner : null, start, end, event?.id)
        .then((p) => live && setPreview(p))
        .catch(() => live && setPreview(null));
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [kind, start, end, owner, admin, event?.id]);
  const blocked = kind === "leave" && !!preview?.blocked;
  const save = useServerFn(saveTeamEntryFn);
  const getDirectory = useServerFn(getTeamDirectoryFn);
  useEffect(() => {
    if (admin) void getDirectory().then(setDirectory).catch(() => setDirectory([]));
  }, [admin, getDirectory]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = teamEntrySchema.safeParse({ ...(event ? { id: event.id } : {}), kind, name, start, end, note, location, ownerId: owner });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check the entry");
    setBusy(true); setError("");
    try {
      await save({ data: parsed.data });
      await onSaved();
      if (kind === "leave") {
        toast.success("Annual leave submitted · Pending. Monica and Joshua have been sent the request.");
      } else toast.success("Team entry saved");
      onClose();
    } catch (err) { setError(friendlyError(err, "Couldn't save this entry. Try again.")); }
    finally { setBusy(false); }
  };
  return <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
      <DialogHeader><DialogTitle>{event ? "Edit team entry" : "Add team entry"}</DialogTitle><DialogDescription>{event?.leaveStatus === "declined" ? "Declined · Update your dates and resubmit." : "Team Calendar"}</DialogDescription></DialogHeader>
      <form onSubmit={submit} className="grid gap-4"><fieldset disabled={busy} className="contents">
        <div className="grid gap-2"><Label htmlFor="teamKind">Event type</Label><Select value={kind} onValueChange={(v) => setKind(v as TeamKind)}><SelectTrigger id="teamKind"><SelectValue /></SelectTrigger><SelectContent>{TEAM_TYPES.filter((t) => admin || t.id !== "birthday").map((t) => <SelectItem key={t.id} value={t.id}>{t.label}</SelectItem>)}</SelectContent></Select></div>
        {admin && directory.length > 0 && <div className="grid gap-2"><Label htmlFor="teamOwner">Team member</Label><Select value={owner} onValueChange={(v) => { setOwner(v); setName(directory.find((d) => d.user_id === v)?.display_name ?? name); }}><SelectTrigger id="teamOwner"><SelectValue /></SelectTrigger><SelectContent>{directory.map((d) => <SelectItem key={d.user_id} value={d.user_id}>{d.display_name}</SelectItem>)}</SelectContent></Select></div>}
        <div className="grid gap-2"><Label htmlFor="teamName">Name</Label><Input id="teamName" required maxLength={150} value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="grid grid-cols-2 gap-3"><div className="grid gap-2"><Label htmlFor="teamStart">Start date</Label><Input id="teamStart" type="date" required value={start} onChange={(e) => { setStart(e.target.value); if (end < e.target.value) setEnd(e.target.value); }} /></div><div className="grid gap-2"><Label htmlFor="teamEnd">End date</Label><Input id="teamEnd" type="date" required min={start} value={end} onChange={(e) => setEnd(e.target.value)} /></div></div>
        {kind === "travel" && <div className="grid gap-2"><Label htmlFor="teamWhere">Where (optional)</Label><Input id="teamWhere" maxLength={250} value={location} onChange={(e) => setLocation(e.target.value)} /></div>}
        <div className="grid gap-2"><Label htmlFor="teamNote">Note (optional)</Label><Textarea id="teamNote" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        {kind === "leave" && preview && preview.conferences.length > 0 && (
          <div role="alert" className={`rounded-md border p-3 text-sm ${preview.blocked ? "border-destructive/40 bg-destructive/10 text-destructive" : "border-amber-300 bg-amber-50 text-amber-900"}`}>
            <p className="font-semibold">{preview.blocked ? "Leave can't be booked for these dates" : "Conference week: admins only"}</p>
            <p className="mt-0.5">
              Leave isn't allowed from a week before a conference until it ends:{" "}
              {preview.conferences.map((c) => `${c.title} (${fmtDay(c.start)}${c.end !== c.start ? ` – ${fmtDay(c.end)}` : ""})`).join("; ")}.
              {preview.blocked ? " Please choose other dates, or ask an admin." : " You can still add it as an admin."}
            </p>
          </div>
        )}
        {kind === "leave" && preview && preview.days > 0 && (
          <div className="rounded-md border bg-muted/40 p-3 text-sm">
            <p>
              <span className="font-semibold">{preview.days} working day{preview.days === 1 ? "" : "s"}</span>
              {": "}
              {preview.unpaid > 0 && `${preview.unpaid} unpaid`}
              {preview.unpaid > 0 && preview.paid > 0 && ", "}
              {preview.paid > 0 && `${preview.paid} paid`}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {preview.unpaid_left_after > 0
                ? `${preview.unpaid_left_after} unpaid day${preview.unpaid_left_after === 1 ? "" : "s"} left after this, for the leave year ${leaveYearLabel(preview.year_start)} (pending requests included).`
                : `All 5 unpaid days are used for the leave year ${leaveYearLabel(preview.year_start)}; further leave is paid.`}
            </p>
          </div>
        )}
        {kind === "leave" && preview && preview.days === 0 && (
          <p className="text-xs text-muted-foreground">These dates are a weekend, so no working days are counted.</p>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter><Button variant="outline" type="button" onClick={onClose}>Cancel</Button><Button type="submit" disabled={blocked}>{busy ? "Saving…" : kind === "leave" ? event ? "Resubmit leave" : "Submit leave" : "Save entry"}</Button></DialogFooter>
      </fieldset></form>
    </DialogContent>
  </Dialog>;
}