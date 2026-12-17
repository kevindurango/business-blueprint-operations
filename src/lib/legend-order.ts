/* The order colour keys are listed in on the printed (and downloaded) Wall Planner: big events first, small ones
   last, as on the Pages planner. Edit this list to change the order; anything not listed (e.g. an event type added
   in the app later) goes after the main programs and before the small/admin items at the end. */

const BIG_TO_SMALL = [
  // Flagship programs and multi-day events
  "blueprint",
  "masterclass",
  "roundtable",
  "conference",
  "masters",
  "mastersbalesin",
  "fasttrack",
  "nzfasttrack",
  "tour",
  // Regular live programs
  "workshop",
  "deepdive",
  "ai",
  "funwithai",
  "marketingmonday",
  "dale",
  // Special events
  "wealth",
  "igrow",
  "onebrain",
  "charity",
  "scool",
  "adventureclub",
  "nzevents",
  "ausevents",
  // Emerging Leaders
  "emergingleaders",
  "elmastermind",
  "elhotseat",
  "elplanning",
];

/** Always last, in this order: meetings, work weeks, online days and holidays. */
const SMALL_LAST = ["ateam", "nzateam", "workweek", "onlineroundtable", "holiday", "xmas"];

/** The Team calendar's keys. */
const TEAM_ORDER = [
  "team-closed",
  "team-holiday",
  "team-approved",
  "team-pending",
  "team-travel",
  "team-dale",
  "team-birthday",
  "team-email",
  "team-declined",
];

export function legendRank(id: string): number {
  const team = TEAM_ORDER.indexOf(id);
  if (team >= 0) return team;
  const big = BIG_TO_SMALL.indexOf(id);
  if (big >= 0) return 100 + big;
  const small = SMALL_LAST.indexOf(id);
  if (small >= 0) return 1000 + small;
  return 500; // not listed: after the main programs, before the small items
}

/** Sorts colour keys big events → small events (stable for keys of equal rank). */
export function sortLegend<T extends { id: string }>(items: T[]): T[] {
  return items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => legendRank(a.item.id) - legendRank(b.item.id) || a.i - b.i)
    .map(({ item }) => item);
}
