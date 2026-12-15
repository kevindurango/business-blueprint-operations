import { eachDayOfInterval, endOfMonth, endOfWeek, format, isSameMonth, isToday, startOfMonth, startOfWeek } from "date-fns";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import type { CalendarEvent } from "@/lib/events";
import type { ByDate } from "@/lib/year-planner";
import { teamAppearance, teamDetailsHint, teamFirstName, teamWeekSegments } from "@/lib/team-presentation";

export function TeamFirstName({ event }: { event: CalendarEvent }) {
  const ref = useRef<HTMLSpanElement>(null);
  const name = teamFirstName(event);
  useEffect(() => {
    const element = ref.current;
    const parent = element?.parentElement;
    if (!element || !parent) return;
    const fit = () => {
      element.style.fontSize = "";
      const size = Number.parseFloat(getComputedStyle(element).fontSize);
      const available = element.clientWidth;
      if (available > 0 && element.scrollWidth > available) element.style.fontSize = `${size * available / element.scrollWidth * 0.98}px`;
    };
    const observer = new ResizeObserver(fit);
    observer.observe(parent);
    fit();
    return () => observer.disconnect();
  }, [name]);
  return <span ref={ref} className="team-entry-name">{name}</span>;
}

export function TeamMonthGrid({ month, byDate, travelLines = {}, closures = {}, holidays = {}, emails = {}, onSelect, onSelectEvent }: {
  month: Date;
  byDate: ByDate;
  /** Dale's and Dean's travel: a black line along the bottom of each day, as on the Master calendar. */
  travelLines?: ByDate;
  /** Office closed / holiday break: a dark grey lower half of the day, as on the Master calendar. */
  closures?: ByDate;
  /** Main public holidays: the holiday's name on the day. */
  holidays?: ByDate;
  /** Email send-outs: a small "✉" label with what goes out that day. */
  emails?: ByDate;
  onSelect: (date: string) => void;
  onSelectEvent: (event: CalendarEvent, date: string) => void;
}) {
  const days = eachDayOfInterval({ start: startOfWeek(startOfMonth(month), { weekStartsOn: 1 }), end: endOfWeek(endOfMonth(month), { weekStartsOn: 1 }) });
  const weeks = Array.from({ length: days.length / 7 }, (_, i) => days.slice(i * 7, i * 7 + 7));
  return <div className="team-month-grid">
    <div className="grid grid-cols-7 pb-2 text-center text-[11px] font-semibold text-muted-foreground">
      {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => <span key={day}>{day}</span>)}
    </div>
    {weeks.map((week, index) => {
      const dates = week.map((day) => format(day, "yyyy-MM-dd"));
      const { segments, lanes } = teamWeekSegments(dates, byDate);
      return <div key={index} className="team-week">
        <div className="team-week-dates">
          {week.map((day, col) => {
            const date = dates[col];
            if (!date) return null;
            const travel = travelLines[date] ?? [];
            return <Button key={date} variant="ghost" onClick={() => onSelect(date)} aria-label={format(day, "EEEE, d MMMM yyyy") + (travel.length ? `, ${travel.map(teamDetailsHint).join(", ")}` : "")} title={travel.length ? travel.map(teamDetailsHint).join(" · ") : undefined} className={`team-date relative ${!isSameMonth(day, month) ? "team-date-outside" : ""}`}>
              <span className={`team-day-number ${isToday(day) ? "bg-primary text-primary-foreground" : ""}`}>{format(day, "d")}</span>
              {closures[date]?.length ? <span title="Office closed" className="office-closed pointer-events-none absolute inset-x-0 bottom-0 flex h-1/2 items-end overflow-hidden px-1 pb-1 text-[10px] font-semibold uppercase sm:px-1.5 sm:tracking-wide"><span className="sm:hidden">Closed</span><span className="hidden sm:inline">Office closed</span></span> : null}
              {travel.length ? <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-foreground" /> : null}
              {emails[date]?.length ? <span title={emails[date].map((m) => `Email: ${m.title}`).join("\n")} className={`team-email pointer-events-none absolute left-7 top-1 truncate rounded px-1.5 py-0.5 text-[10px] font-semibold ${holidays[date]?.length ? "max-w-[38%]" : "max-w-[80%]"}`}>✉ {emails[date].length > 1 ? `${emails[date].length} emails` : emails[date][0].title}</span> : null}
                            {holidays[date]?.length ? <span title={holidays[date].map((h) => h.title).join(", ")} className={`team-holiday pointer-events-none absolute right-1 top-1 truncate rounded px-1.5 py-0.5 text-[10px] font-semibold ${emails[date]?.length ? "max-w-[45%]" : "max-w-[70%]"}`}>{holidays[date][0].title}</span> : null}
            </Button>;
          })}
        </div>
        <div className="team-week-bars" style={{ gridTemplateRows: `repeat(${lanes}, minmax(26px, 1fr))` }}>
          {segments.map(({ event, start, span, lane, date }) => <Button
            key={`${event.id}-${date}`}
            variant="ghost"
            aria-label={teamDetailsHint(event)}
            title={teamDetailsHint(event)}
            onClick={() => onSelectEvent(event, date)}
            className={`team-entry-bar ${teamAppearance(event)}`}
            style={{ gridColumn: `${start + 1} / span ${span}`, gridRow: lane + 1 }}
          >
            <span className="team-bar-dividers" aria-hidden="true">{Array.from({ length: span }, (_, i) => <span key={i} />)}</span>
            <TeamFirstName event={event} />
          </Button>)}
        </div>
      </div>;
    })}
  </div>;
}

export function TeamLegend() {
  return <div aria-label="Team Calendar color legend" className="team-legend">
    {[
      ["team-birthday", "Birthdays"],
      ["team-approved", "Annual Leave (Approved)"],
      ["team-pending", "Annual Leave (Pending)"],
      ["team-travel", "Travel"],
      ["team-declined", "Declined (requester only)"],
    ].map(([appearance, label]) => <span key={appearance} className="flex items-center gap-1.5 text-[11px] font-medium">
      <span className={`team-legend-swatch ${appearance}`} aria-hidden="true" />{label}
    </span>)}
  </div>;
}