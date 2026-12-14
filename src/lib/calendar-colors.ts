import { categoryById, categoryOn } from "./events";
import { isDaleTravel, isOfficeClosed, isTeamHoliday, visibleIn, type CalendarView } from "./calendar-views";
import { teamAppearance } from "./team-presentation";
import type { ByDate } from "./year-planner";

export type CalendarColor = { id: string; label: string; count: number; color?: string; appearance?: string };
const teamLabels: Record<string, string> = {
  "team-birthday": "Birthdays",
  "team-approved": "Annual Leave (Approved)",
  "team-pending": "Annual Leave (Pending)",
  "team-travel": "Travel",
  "team-closed": "Office Closure",
  "team-holiday": "Main Public Holiday",
  "team-dale": "Dale Travel",
  "team-declined": "Declined (requester only)",
};

/** Count occupied event-day stripes before color filters, but after view/access/deletion filtering. */
export function calendarColors(byDate: ByDate, view: CalendarView, year: number): CalendarColor[] {
  const colors = new Map<string, CalendarColor>();
  for (const [date, events] of Object.entries(byDate)) {
    if (!date.startsWith(`${year}-`)) continue;
    for (const event of events) {
      if (!visibleIn(event, view)) continue;
      const id = colorIdOn(event, date, view);
      const existing = colors.get(id);
      if (existing) { existing.count += 1; continue; }
      if (view === "team")
        colors.set(id, {
          id,
          label: teamLabels[id] ?? "Team",
          ...(id === "team-holiday" ? { color: categoryById.holiday?.color } : { appearance: id }),
          count: 1,
        });
      else {
        const category = categoryById[id];
        if (category) colors.set(id, { id, label: category.label, color: category.color, count: 1 });
      }
    }
  }
  return [...colors.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/** The colour (legend chip) an event belongs to on a day, in a view. */
export function colorIdOn(event: Parameters<typeof categoryOn>[0], date: string, view: CalendarView) {
  if (view !== "team") return categoryOn(event, date);
  if (isOfficeClosed(event)) return "team-closed";
  if (isTeamHoliday(event)) return "team-holiday";
  if (isDaleTravel(event)) return "team-dale";
  return teamAppearance(event);
}