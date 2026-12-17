import { lazy, Suspense, useEffect, useState } from "react";
import { format, isValid, parseISO } from "date-fns";
import {
  ArrowUpRight,
  CalendarDays,
  ClipboardList,
  Clock,
  MapPin,
  Megaphone,
  Mic,
  Pencil,
  Target,
  Trash2,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
// The month picker (a large library) is downloaded the first time it's opened.
const Calendar = lazy(() =>
  import("@/components/ui/calendar").then((m) => ({ default: m.Calendar })),
);
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { categoryById, type CalendarEvent } from "@/lib/events";
import { eventActionLabel, eventTimeLabel } from "@/lib/event-presentation";
import { CalendarAudienceTags } from "./CalendarAudienceTags";
import { teamKindOf, teamLabel } from "@/lib/calendar-views";

export function CategoryDot({
  category,
  className = "",
}: {
  category: string;
  className?: string;
}) {
  const c = categoryById[category];
  return (
    <span
      className={`inline-block size-2 shrink-0 rounded-full ring-1 ring-border ${className}`}
      style={{ backgroundColor: c?.color }}
    />
  );
}

/** Inline date editor. Picking from the calendar moves the event straight away; a typed date waits for Enter or
 *  the "Move" button, so typing a year digit by digit never moves the event to the dates in between. */
function DateField({ value, onChange }: { value: string; onChange: (iso: string) => void }) {
  const [text, setText] = useState(value);
  const [open, setOpen] = useState(false);

  useEffect(() => setText(value), [value]);

  const valid = (raw: string) => raw.length === 10 && isValid(parseISO(raw));
  const pending = valid(text) && text !== value;
  const commit = () => {
    if (pending) onChange(text);
    else setText(value);
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        type="date"
        aria-label="Event date"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          } else if (e.key === "Escape" && text !== value) {
            e.stopPropagation();
            setText(value);
          }
        }}
        className="h-9 min-w-0 flex-1"
      />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" size="icon" className="size-9" aria-label="Pick a new date">
            <CalendarDays className="size-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="end">
          <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading…</div>}>
            <Calendar
              mode="single"
              selected={isValid(parseISO(value)) ? parseISO(value) : undefined}
              defaultMonth={isValid(parseISO(value)) ? parseISO(value) : undefined}
              onSelect={(d) => {
                if (!d) return;
                setOpen(false);
                const iso = format(d, "yyyy-MM-dd");
                if (iso !== value) onChange(iso);
              }}
              className="p-3 pointer-events-auto"
            />
          </Suspense>
        </PopoverContent>
      </Popover>
      {pending && (
        <div className="flex w-full items-center gap-2">
          <Button size="sm" onClick={commit}>
            Move to {format(parseISO(text), "EEE d MMM yyyy")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setText(value)}>
            Cancel
          </Button>
        </div>
      )}
    </div>
  );
}

const FIELD_ICONS: Record<string, typeof Target> = {
  what: ClipboardList,
  why: Target,
  who: Users,
  where: MapPin,
  platforms: Megaphone,
};

/** Render "Label: value" description lines as separate, labelled detail cards. */
function DetailBreakdown({ description }: { description: string }) {
  const lines = description
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const fields: { label: string; value: string }[] = [];
  const rest: string[] = [];

  for (const line of lines) {
    const match = line.match(/^([A-Za-z][A-Za-z /'-]{0,20}):\s*(.+)$/);
    const key = match?.[1].trim().toLowerCase();
    if (match && key && key in FIELD_ICONS)
      fields.push({ label: match[1].trim(), value: match[2].trim() });
    else rest.push(line);
  }

  if (!fields.length) {
    return (
      <p className="text-sm leading-relaxed text-muted-foreground whitespace-pre-line">
        {description}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {fields.map((f) => {
        const Icon = FIELD_ICONS[f.label.toLowerCase()] ?? ClipboardList;
        return (
          <div key={f.label} className="rounded-xl bg-secondary/70 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
              <Icon className="size-3.5 shrink-0" />
              {f.label}
            </div>
            <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-line break-words text-foreground">
              {f.value}
            </p>
          </div>
        );
      })}
      {rest.length > 0 && (
        <p className="text-sm leading-relaxed text-muted-foreground whitespace-pre-line">
          {rest.join("\n")}
        </p>
      )}
    </div>
  );
}

export function EventDetail({
  event,
  dateLabel,
  onDelete,
  onEdit,
  onDateChange,
  showTags,
  onApprove,
  onDecline,
}: {
  event: CalendarEvent;
  dateLabel: string;
  onDelete?: () => void;
  onEdit?: () => void;
  onDateChange?: (iso: string) => void;
  showTags?: boolean;
  onApprove?: () => Promise<void>;
  onDecline?: () => Promise<void>;
}) {
  const meta = categoryById[event.category];
  const [reviewing, setReviewing] = useState(false);
  return (
    <div className="flex flex-col gap-5">
      <div>
        <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-widest text-muted-foreground">
          <CategoryDot category={event.category} />
          {meta?.label}
        </div>
        <h3 className="mt-2 font-display text-2xl font-semibold leading-tight text-foreground">
          {teamKindOf(event) ? teamLabel(event) : event.title}
        </h3>
        {event.leaveStatus && (
          <p className="mt-2 text-sm font-semibold capitalize">{event.leaveStatus}</p>
        )}
        {teamKindOf(event) && !event.leaveStatus && (
          <p className="mt-2 text-sm font-semibold">Status: No approval required</p>
        )}
        {showTags && (
          <div className="mt-2">
            <CalendarAudienceTags event={event} />
          </div>
        )}
      </div>

      <dl className="grid gap-3 rounded-xl bg-secondary/70 p-4 text-sm">
        <div className="flex items-center gap-3">
          <CalendarDays className="size-4 shrink-0 text-muted-foreground" />
          <dd className="min-w-0 truncate">{dateLabel}</dd>
        </div>
        <div className="flex items-center gap-3">
          <Clock className="size-4 shrink-0 text-muted-foreground" />
          <dd className="min-w-0 whitespace-pre-line break-words">{eventTimeLabel(event)}</dd>
        </div>
        <div className="flex items-center gap-3">
          <MapPin className="size-4 shrink-0 text-muted-foreground" />
          <dd className="min-w-0 whitespace-pre-line break-words">{event.location}</dd>
        </div>
        {event.audience && (
          <div className="flex items-center gap-3">
            <Users className="size-4 shrink-0 text-muted-foreground" />
            <dd className="min-w-0 truncate">
              {event.audience === "platinum" ? "Platinum members only" : "All members"}
            </dd>
          </div>
        )}
        {event.speaker && (
          <div className="flex items-center gap-3">
            <Mic className="size-4 shrink-0 text-muted-foreground" />
            <dd className="min-w-0 truncate">{event.speaker}</dd>
          </div>
        )}
      </dl>

      {onDateChange && (
        <div className="rounded-xl border border-border p-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
            Reschedule
          </p>
          <DateField value={event.date} onChange={onDateChange} />
          <p className="mt-2 text-[11px] text-muted-foreground">
            Pick a date, or type one and press Enter, to move this event.
          </p>
        </div>
      )}

      {event.description && <DetailBreakdown description={event.description} />}
      {(onApprove || onDecline) && (
        <div className="flex gap-2">
          {onApprove && (
            <Button
              disabled={reviewing}
              onClick={async () => {
                setReviewing(true);
                try {
                  await onApprove();
                } finally {
                  setReviewing(false);
                }
              }}
            >
              Approve leave
            </Button>
          )}
          {onDecline && (
            <Button
              variant="outline"
              disabled={reviewing}
              onClick={async () => {
                setReviewing(true);
                try {
                  await onDecline();
                } finally {
                  setReviewing(false);
                }
              }}
            >
              Decline leave
            </Button>
          )}
        </div>
      )}

      {event.url && (
        <Button asChild size="lg" className="w-full">
          <a href={event.url} target="_blank" rel="noopener noreferrer">
            {eventActionLabel(event)}
            <ArrowUpRight className="size-4" />
          </a>
        </Button>
      )}

      {(onEdit || onDelete) && (
        <div className="flex gap-2">
          {onEdit && (
            <Button variant="outline" className="flex-1" onClick={onEdit}>
              <Pencil className="size-4" /> Edit event
            </Button>
          )}
          {onDelete && (
            <Button
              variant="outline"
              className="flex-1 text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={onDelete}
            >
              <Trash2 className="size-4" /> Delete
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
