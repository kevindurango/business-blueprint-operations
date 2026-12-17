import { friendlyError } from "@/lib/friendly-error";
import { useEffect, useMemo, useState } from "react";
import { format, parseISO } from "date-fns";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { categoryForType, getEventTypes, type EventTypeValue } from "@/lib/custom-events";
import { categoryById, groupOf, type CalendarEvent, type CategoryGroup } from "@/lib/events";
import { AUDIENCES, audienceLabel, showInOf, viewsForType, type Audience } from "@/lib/calendar-views";
import {
  AUDIENCE_LABEL,
  MAX_REPEATS,
  TIME_ZONES,
  daysBetween,
  formatTime,
  monthlyLabel,
  repeatDates,
  ruleFor,
  shiftDate,
  timeZoneOf,
  type EventAudience,
  type Repeat,
  type TimeZoneLabel,
} from "@/lib/event-rules";

const GROUPS: { id: CategoryGroup; label: string }[] = [
  { id: "live", label: "BB Live Events" },
  { id: "travel", label: "Travel and Availability" },
  { id: "marketing", label: "Marketing & Launches" },
  { id: "ops", label: "Internal Operations" },
];

const PLATFORMS = ["Facebook Ads", "Email", "YouTube", "Google Ads", "Organic Social"];

const empty = {
  group: "live" as CategoryGroup,
  title: "",
  type: "Deep Dive" as EventTypeValue,
  speaker: "",
  description: "",
  url: "",
  start: "09:00",
  end: "10:00",
  startDate: "",
  endDate: "",
  location: "Online",
  timeZone: "" as TimeZoneLabel,
  audience: "all" as EventAudience,
  repeat: "none" as Repeat,
  repeatUntil: "",
  // travel
  destination: "",
  reason: "",
  // marketing
  platforms: [] as string[],
  campaign: "",
  // internal operations
  what: "",
  why: "",
  who: "",
  showIn: [...AUDIENCES] as Audience[],
};

const parseTimes = (time?: string) => {
  const m = (time ?? "").match(/(\d{1,2}:\d{2})\s*[–-]\s*(\d{1,2}:\d{2})/);
  if (m) return { start: m[1].padStart(5, "0"), end: m[2].padStart(5, "0") };
  const single = (time ?? "").match(/^(\d{1,2}:\d{2})$/);
  return single ? { start: single[1].padStart(5, "0"), end: empty.end } : null;
};

/** The type's group, and its "Rules for event" defaults when it has any. */
const groupForType = (type: string): CategoryGroup => {
  const c = categoryById[categoryForType(type)];
  return c ? groupOf(c) : "live";
};
const withRule = <T extends typeof empty>(f: T, type: string): T => {
  const rule = ruleFor(categoryForType(type));
  const next = { ...f, type, group: groupForType(type) };
  if (!rule) return next;
  return {
    ...next,
    start: rule.start,
    end: rule.end,
    timeZone: rule.timeZone,
    url: rule.url,
    showIn: [...rule.showIn],
    audience: rule.audience,
    location: rule.location,
    ...(rule.speaker ? { speaker: rule.speaker } : {}),
  };
};

const lineValue = (text: string, key: string) =>
  text.split("\n").find((l) => l.toLowerCase().startsWith(`${key.toLowerCase()}:`))?.slice(key.length + 1).trim() ?? "";

export function AddEventDialog({
  date,
  rangeEnd,
  open,
  onOpenChange,
  onSave,
  onSaveMany,
  event,
}: {
  date: string | null;
  /** Inclusive last day of an existing multi-day series, when editing. */
  rangeEnd?: string | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onSave: (event: CalendarEvent) => void | Promise<void>;
  /** Save several events at once (a repeating event). */
  onSaveMany?: (events: CalendarEvent[]) => void | Promise<void>;
  event?: CalendarEvent | null;
}) {
  const [form, setForm] = useState(empty);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Adding starts with just the main details; editing an event shows everything.
  const [showMore, setShowMore] = useState(false);
  // A problem in a hidden field opens the full form so it can be fixed.
  useEffect(() => {
    if (error) setShowMore(true);
  }, [error]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setIsSubmitting(false);
    setShowMore(!!event);
    const startDate = date ?? "";
    const endDate = rangeEnd && rangeEnd > startDate ? rangeEnd : startDate;
    if (event) {
      const times = parseTimes(event.time);
      const category = categoryById[event.category];
      const group = category ? groupOf(category) : "live";
      const desc = event.description ?? "";
      setForm({
        ...empty,
        showIn: showInOf(event),
        group,
        title: event.title ?? "",
        type: category?.label ?? empty.type,
        speaker: event.speaker ?? "",
        description: desc,
        url: event.url ?? "",
        start: times?.start ?? empty.start,
        end: times?.end ?? empty.end,
        startDate,
        endDate,
        location: event.location ?? "",
        timeZone: timeZoneOf(event.time),
        audience: event.audience ?? "all",
        destination: group === "travel" && !/online/i.test(event.location ?? "") ? (event.location ?? "") : "",
        reason: group === "travel" ? (lineValue(desc, "Why") || desc) : "",
        campaign: group === "marketing" ? desc.split("\n").filter((l) => !/^platforms:/i.test(l)).join("\n").trim() : "",
        platforms:
          group === "marketing"
            ? lineValue(desc, "Platforms").split(",").map((p) => p.trim()).filter(Boolean)
            : [],
        what: group === "ops" ? (event.title ?? "") : "",
        why: group === "ops" ? lineValue(desc, "Why") || desc : "",
        who:
          group === "ops"
            ? lineValue(desc, "Who")
            : group === "travel"
              ? lineValue(desc, "Who") || (event.title ?? "")
              : "",
      });
    } else {
      setForm(withRule({ ...empty, startDate, endDate, repeatUntil: "" }, empty.type));
    }
  }, [open, event, date, rangeEnd]);

  const typeGroups = useMemo(
    () =>
      GROUPS.map((g) => ({ ...g, types: getEventTypes(g.id) })).filter((g) => g.types.length),
    [],
  );
  /** The calendars this event type appears in (the Master calendar always shows everything). */
  const calendarsText = (() => {
    const views = viewsForType(categoryForType(form.type));
    return views.length ? `Master, ${views.map(audienceLabel).join(", ")}` : "Master only";
  })();
  /** One line describing what's pre-filled behind "Edit more details". */
  const moreSummary = useMemo(() => {
    const parts: string[] = [];
    const cals = calendarsText;
    if (form.group === "live") {
      parts.push(form.location || "No location", AUDIENCE_LABEL[form.audience] === "All" ? "All members" : AUDIENCE_LABEL[form.audience]);
      if (form.timeZone) parts.push(form.timeZone);
      if (form.url) parts.push(`Link: ${form.url.replace(/^https?:\/\//, "").replace(/\/$/, "")}`);
    } else if (form.group === "marketing") {
      parts.push(form.platforms.length ? form.platforms.join(", ") : "No platforms yet");
      if (form.url) parts.push("Drive link added");
    } else if (form.group === "travel") {
      parts.push(form.destination ? `Where: ${form.destination}` : "Where and why: optional");
    } else {
      parts.push(form.why || form.who ? "Why / who added" : "Why and who: optional");
      if (form.timeZone) parts.push(form.timeZone);
    }
    if (form.group !== "travel") parts.unshift(cals);
    return parts.join(" · ");
  }, [form, calendarsText]);

  const repeatList = useMemo(
    () => (event ? [form.startDate] : repeatDates(form.startDate, form.repeat, form.repeatUntil)),
    [event, form.startDate, form.repeat, form.repeatUntil],
  );
  const needsSpeaker =
    form.group === "live" && /deep dive|workshop|masterclass|dale direct|ai friday/i.test(form.type);
  

  const togglePlatform = (p: string) =>
    setForm((f) => ({
      ...f,
      platforms: f.platforms.includes(p)
        ? f.platforms.filter((x) => x !== p)
        : [...f.platforms, p],
    }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setError(null);
    const startDate = form.startDate || date;
    if (!startDate) return;
    const isMarketing = form.group === "marketing";
    const endDate = !isMarketing && form.endDate && form.endDate > startDate ? form.endDate : undefined;
    if (!isMarketing && form.endDate && form.endDate < startDate)
      return setError("End date must be on or after the start date.");
    if (isMarketing && !form.start) return setError("Please enter a release time.");
    if (!form.type) return setError("Please choose an event type.");

    if (form.group === "travel" && !form.who.trim())
      return setError("Please enter who this applies to.");

    const rawTitle = (
      form.group === "ops" ? form.what : form.group === "travel" ? form.who : form.title
    ).trim();
    const title = rawTitle || form.type;
    if (rawTitle.length > 120) return setError("Title must be under 120 characters.");
    const url = form.url.trim();
    if (url && !/^https?:\/\//i.test(url)) return setError("Link must start with http:// or https://");

    let location = "Online";
    let description = form.description.trim();

    if (form.group === "live") {
      location = form.location.trim() || "Online";
    } else if (form.group === "travel") {
      location = form.destination.trim() || form.type;
      description = [
        form.who.trim() ? `Who: ${form.who.trim()}` : "",
        form.reason.trim() ? `Why: ${form.reason.trim()}` : "",
      ]
        .filter(Boolean)
        .join("\n");
    } else if (form.group === "marketing") {
      description = [
        form.campaign.trim(),
        form.platforms.length ? `Platforms: ${form.platforms.join(", ")}` : "",
      ]
        .filter(Boolean)
        .join("\n");
      location = form.platforms[0] ?? "Online";
    } else {
      description = [
        form.why.trim() ? `Why: ${form.why.trim()}` : "",
        form.who.trim() ? `Who: ${form.who.trim()}` : "",
      ]
        .filter(Boolean)
        .join("\n");
      location = "Internal";
    }

    if (!event && form.repeat !== "none") {
      if (!form.repeatUntil) return setError("Choose the date the event repeats until.");
      if (form.repeatUntil < startDate) return setError("The repeat end date must be after the start date.");
    }

    setIsSubmitting(true);
    try {
      const base: CalendarEvent = {
        ...(event ?? {}),
        id: event ? event.id : `custom-${crypto.randomUUID()}`,
        seriesId: event?.seriesId ?? `series-${crypto.randomUUID()}`,
        title,
        showIn: form.showIn,
        date: startDate,
        endDate,
        time:
          form.group === "travel"
            ? "All day"
            : isMarketing
              ? form.start
              : formatTime(form.start, form.end, form.timeZone),
        location,
        category: categoryForType(form.type),
        description: description.slice(0, 1000),
        speaker: needsSpeaker ? form.speaker.trim() || undefined : undefined,
        url: url || undefined,
        actionLabel: "Open destination",
        short: title.toUpperCase(),
        audience: form.group === "live" ? form.audience : undefined,
      };
      if (event || repeatList.length <= 1) {
        await onSave(base);
      } else {
        // One calendar event per date, each with its own id so it can be edited or removed on its own.
        const span = endDate ? daysBetween(startDate, endDate) : 0;
        const all = repeatList.map((d) => ({
          ...base,
          id: `custom-${crypto.randomUUID()}`,
          seriesId: `series-${crypto.randomUUID()}`,
          date: d,
          endDate: span ? shiftDate(d, span) : undefined,
        }));
        if (onSaveMany) await onSaveMany(all);
        else for (const e of all) await onSave(e);
      }
      onOpenChange(false);
    } catch (err) {
      setError(friendlyError(err, "Saving failed. Please try again."));
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display">{event ? "Edit event" : "Add event"}</DialogTitle>
          <DialogDescription>
            {date ? format(parseISO(date), "EEEE, d MMMM yyyy") : ""}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="flex flex-col gap-4">
          <fieldset disabled={isSubmitting} className="contents">
            <div className="grid gap-2">
              <Label>Event type</Label>
              <Select
                value={form.type}
                onValueChange={(v) => {
                  if (!v) return;
                  const emailType = /weekly newsletter|monthly members update/i.test(v);
                  setForm((f) => {
                    const next = withRule(f, v as EventTypeValue);
                    return {
                      ...next,
                      platforms:
                        emailType && !next.platforms.includes("Email")
                          ? [...next.platforms, "Email"]
                          : next.platforms,
                    };
                  });
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select event type" />
                </SelectTrigger>
                <SelectContent>
                  {typeGroups.map((g) => (
                    <SelectGroup key={g.id}>
                      <SelectLabel>{g.label}</SelectLabel>
                      {g.types.map((t) => (
                        <SelectItem key={t.value} value={t.value}>
                          {t.value}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
              {ruleFor(categoryForType(form.type)) && (
                <p className="text-[11px] text-muted-foreground">
                  Time, link, calendars, audience and location are filled in from the event rules. Change anything you need.
                </p>
              )}
            </div>

            {form.group === "marketing" ? (
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-2">
                  <Label htmlFor="releaseDate">Release Date</Label>
                  <Input id="releaseDate" type="date" required value={form.startDate}
                    onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="releaseTime">Release Time</Label>
                  <Input id="releaseTime" type="time" required value={form.start}
                    onChange={(e) => setForm({ ...form, start: e.target.value })} />
                </div>
              </div>
            ) : (
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-2">
                <Label htmlFor="startDate">Start date</Label>
                <Input
                  id="startDate"
                  type="date"
                  value={form.startDate}
                  onChange={(e) => {
                    const startDate = e.target.value;
                    setForm((f) => ({
                      ...f,
                      startDate,
                      endDate: !f.endDate || f.endDate < startDate ? startDate : f.endDate,
                    }));
                  }}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="endDate">End date</Label>
                <Input
                  id="endDate"
                  type="date"
                  min={form.startDate}
                  value={form.endDate}
                  onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                />
              </div>
            </div>

            )}

            {form.group !== "travel" && form.group !== "marketing" && (
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-2">
                <Label htmlFor="start">Start time</Label>
                <Input
                  id="start"
                  type="time"
                  value={form.start}
                  onChange={(e) => setForm({ ...form, start: e.target.value })}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="end">End time</Label>
                <Input
                  id="end"
                  type="time"
                  value={form.end}
                  onChange={(e) => setForm({ ...form, end: e.target.value })}
                />
              </div>
            </div>
            )}

            {form.group !== "ops" && form.group !== "travel" && (
              <div className="grid gap-2">
                <Label htmlFor="title">Event title / topic (optional)</Label>
                <Input
                  id="title"
                  maxLength={120}
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="Q3 pipeline deep dive"
                />
              </div>
            )}

            {form.group === "travel" && (
              <div className="grid gap-2">
                  <Label htmlFor="travelWho">Who</Label>
                  <Input
                    id="travelWho"
                    maxLength={150}
                    required
                    value={form.who}
                    onChange={(e) => setForm({ ...form, who: e.target.value })}
                    placeholder="Dale Beaumont"
                  />
                </div>
            )}

            {form.group === "ops" && (
                <div className="grid gap-2">
                  <Label htmlFor="what">What (meeting title / topic)</Label>
                  <Input
                    id="what"
                    maxLength={120}
                    value={form.what}
                    onChange={(e) => setForm({ ...form, what: e.target.value })}
                    placeholder="Quarterly planning session"
                  />
                </div>
            )}

            {!event && form.group !== "travel" && (
              <div className="grid gap-2 rounded-md border p-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="grid gap-2">
                    <Label>Repeat</Label>
                    <Select value={form.repeat} onValueChange={(v) => setForm({ ...form, repeat: v as Repeat })}>
                      <SelectTrigger aria-label="Repeat">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Doesn't repeat</SelectItem>
                        <SelectItem value="daily">Daily</SelectItem>
                        <SelectItem value="weekly">Weekly</SelectItem>
                        <SelectItem value="fortnightly">Biweekly (every 2 weeks)</SelectItem>
                        <SelectItem value="monthly">{monthlyLabel(form.startDate)}</SelectItem>
                        <SelectItem value="annual">Annually</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {form.repeat !== "none" && (
                    <div className="grid gap-2">
                      <Label htmlFor="repeatUntil">Until</Label>
                      <Input
                        id="repeatUntil"
                        type="date"
                        min={form.startDate}
                        value={form.repeatUntil}
                        onChange={(e) => setForm({ ...form, repeatUntil: e.target.value })}
                      />
                    </div>
                  )}
                </div>
                {form.repeat !== "none" && form.repeatUntil && (
                  <p className="text-xs text-muted-foreground">
                    Adds {repeatList.length} event{repeatList.length === 1 ? "" : "s"}
                    {repeatList.length > 1 &&
                      `: ${repeatList.slice(0, 3).map((d) => format(parseISO(d), "EEE d MMM")).join(", ")}${repeatList.length > 3 ? ` … ${format(parseISO(repeatList[repeatList.length - 1]), "EEE d MMM yyyy")}` : ""}`}
                    {repeatList.length >= MAX_REPEATS && ` (at most ${MAX_REPEATS} at a time)`}. Each can be edited or removed on its own.
                  </p>
                )}
              </div>
            )}

            {!showMore && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">
                <span className="min-w-0">{moreSummary}</span>
                <Button type="button" variant="outline" size="sm" onClick={() => setShowMore(true)}>
                  Edit more details
                </Button>
              </div>
            )}

            {showMore && (
              <>
            <div className="grid gap-1"><Label>Shows in</Label>
              {/* Each calendar shows a fixed list of event types, so this follows the type. */}
              <p className="rounded-md border p-3 text-sm text-muted-foreground">{calendarsText}</p>
            </div>
            {form.group !== "travel" && form.group !== "marketing" && (
              <div className="grid gap-2 sm:max-w-[50%]">
                <Label>Time zone</Label>
                <Select value={form.timeZone || "none"} onValueChange={(v) => setForm({ ...form, timeZone: (v === "none" ? "" : v) as TimeZoneLabel })}>
                  <SelectTrigger aria-label="Time zone">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Not set</SelectItem>
                    {TIME_ZONES.map((z) => (
                      <SelectItem key={z} value={z}>
                        {z.replace(" time", "")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {form.group === "live" && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div className="grid gap-2">
                    <Label htmlFor="location">Location / venue</Label>
                    <Input
                      id="location"
                      maxLength={250}
                      value={form.location}
                      onChange={(e) => setForm({ ...form, location: e.target.value })}
                      placeholder="Online, or the venue address"
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label>Audience</Label>
                    <Select value={form.audience} onValueChange={(v) => setForm({ ...form, audience: v as EventAudience })}>
                      <SelectTrigger aria-label="Audience">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(Object.keys(AUDIENCE_LABEL) as EventAudience[]).map((a) => (
                          <SelectItem key={a} value={a}>
                            {AUDIENCE_LABEL[a]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {needsSpeaker && (
                  <div className="grid gap-2">
                    <Label htmlFor="speaker">Speaker / presenter</Label>
                    <Input
                      id="speaker"
                      maxLength={100}
                      value={form.speaker}
                      onChange={(e) => setForm({ ...form, speaker: e.target.value })}
                      placeholder="Dale Beaumont"
                    />
                  </div>
                )}

                <div className="grid gap-2">
                  <Label htmlFor="description">Short description</Label>
                  <Textarea
                    id="description"
                    rows={3}
                    maxLength={1000}
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    placeholder="What the session covers…"
                  />
                </div>
              </>
            )}

            {form.group === "travel" && (
              <>
                <div className="grid gap-2">
                  <Label htmlFor="destination">Where (optional)</Label>
                  <Input
                    id="destination"
                    maxLength={150}
                    value={form.destination}
                    onChange={(e) => setForm({ ...form, destination: e.target.value })}
                    placeholder="Singapore"
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="reason">Why (optional)</Label>
                  <Textarea
                    id="reason"
                    rows={3}
                    maxLength={1000}
                    value={form.reason}
                    onChange={(e) => setForm({ ...form, reason: e.target.value })}
                    placeholder="Annual leave — back on Monday"
                  />
                </div>
              </>
            )}

            {form.group === "marketing" && (
              <>
                <div className="grid gap-2">
                  <Label>Platform / channels</Label>
                  <div className="grid grid-cols-2 gap-2 rounded-md border p-3">
                    {PLATFORMS.map((p) => (
                      <label key={p} className="flex items-center gap-2 text-sm">
                        <Checkbox
                          checked={form.platforms.includes(p)}
                          onCheckedChange={() => togglePlatform(p)}
                        />
                        {p}
                      </label>
                    ))}
                  </div>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="campaign">Campaign description / objectives</Label>
                  <Textarea
                    id="campaign"
                    rows={3}
                    maxLength={1000}
                    value={form.campaign}
                    onChange={(e) => setForm({ ...form, campaign: e.target.value })}
                    placeholder="Drive registrations for the March intake…"
                  />
                </div>
              </>
            )}

            {form.group === "ops" && (
              <>
                <div className="grid gap-2">
                  <Label htmlFor="why">Why (objective / purpose)</Label>
                  <Textarea
                    id="why"
                    rows={2}
                    maxLength={500}
                    value={form.why}
                    onChange={(e) => setForm({ ...form, why: e.target.value })}
                    placeholder="Lock in Q3 priorities"
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="who">Who (key attendees / departments)</Label>
                  <Textarea
                    id="who"
                    rows={2}
                    maxLength={500}
                    value={form.who}
                    onChange={(e) => setForm({ ...form, who: e.target.value })}
                    placeholder="Leadership team, Marketing"
                  />
                </div>
              </>
            )}

            {form.group !== "ops" && form.group !== "travel" && (
              <div className="grid gap-2">
                <Label htmlFor="url">
                  {form.group === "marketing"
                    ? "👉 Google Drive Link / Copy Document"
                    : "App / destination link"}
                </Label>
                <Input
                  id="url"
                  type="url"
                  value={form.url}
                  onChange={(e) => setForm({ ...form, url: e.target.value })}
                  placeholder={
                    form.group === "marketing"
                      ? "👉 https://drive.google.com/… (e.g. Email copies, ad assets, graphics)"
                      : "https://zoom.us/j/…"
                  }
                />
              </div>
            )}

              </>
            )}

            {error && <p className="text-sm text-destructive">{error}</p>}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? "Saving…" : event ? "Save changes" : "Save event"}
              </Button>
            </DialogFooter>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  );
}
