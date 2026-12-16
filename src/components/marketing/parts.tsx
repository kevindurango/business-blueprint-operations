// Small shared pieces for the Marketing screens.
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { addDays, dayDiff, fmtDate, today } from "@/lib/cc/dates";
import { statusOf, TZ_LABEL, type MkContent, type MkData } from "@/lib/marketing/data";

export function MkStatusPill({ status, className }: { status: string; className?: string }) {
  const s = statusOf(status);
  return (
    <span
      className={cn(
        "inline-flex h-[22px] items-center whitespace-nowrap rounded-full px-2 text-[11px] font-semibold",
        s.tone,
        className,
      )}
    >
      {s.label}
    </span>
  );
}

export const PRIORITY_TONE: Record<string, string> = {
  urgent: "bg-[var(--bb-orange-deep)] text-white",
  high: "bg-orange-100 text-orange-900",
  medium: "bg-muted text-muted-foreground",
  low: "bg-muted text-muted-foreground",
};

/** Short platform codes for tight spaces (calendar chips). */
const SHORT: Record<string, string> = {
  facebook: "FB",
  instagram: "IG",
  linkedin: "IN",
  youtube: "YT",
  tiktok: "TT",
  email: "Email",
  website: "Web",
  other: "Other",
};
export function PlatformChips({ ids, d, short }: { ids: string[]; d: MkData; short?: boolean }) {
  if (!ids.length) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {ids.map((id) => (
        <span
          key={id}
          className="rounded bg-[var(--bb-navy)]/8 px-1.5 py-px text-[10px] font-semibold text-[var(--bb-navy)] dark:bg-white/10 dark:text-white"
        >
          {short ? (SHORT[id] ?? id) : (d.platforms.find((p) => p.id === id)?.label ?? id)}
        </span>
      ))}
    </span>
  );
}

export const personName = (d: MkData, id: string | null | undefined) =>
  (id && d.people.find((p) => p.id === id)?.name) || null;
export const firstName = (d: MkData, id: string | null | undefined) =>
  personName(d, id)?.split(/\s+/)[0] ?? null;
export const initials = (name: string | null) =>
  name
    ? name
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0])
        .join("")
        .toUpperCase()
    : "?";

/** Still to be done (not approved or beyond), so lateness matters. */
export const isOpenWork = (c: MkContent) =>
  !["approved", "scheduled", "published", "archived"].includes(c.status);
/** Past its due date and not yet approved; or past its publish date and not yet published. */
export function isOverdue(c: MkContent, now = today()) {
  if (c.status === "archived" || c.status === "published") return false;
  if (c.due_date && c.due_date < now && isOpenWork(c)) return true;
  return !!c.publish_date && c.publish_date < now;
}
export const overdueText = (c: MkContent) => {
  const now = today();
  if (c.due_date && c.due_date < now && isOpenWork(c))
    return `Overdue · due ${fmtDate(c.due_date)}`;
  if (c.publish_date && c.publish_date < now)
    return `Publish date passed (${fmtDate(c.publish_date)}), not marked published`;
  return "";
};

/** "Mon, 20 Jan · 10:00 am Sydney" */
export function whenText(c: MkContent) {
  if (!c.publish_date) return "No publish date";
  const t = c.publish_time ? fmtClock(c.publish_time) : "";
  return `${fmtDate(c.publish_date)}${t ? ` · ${t} ${TZ_LABEL[c.time_zone] ?? c.time_zone}` : ""}`;
}
export const fmtClock = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};

/** Monday-first weeks covering a month: 5 or 6 rows of 7 dates (YYYY-MM-DD). */
export function monthGrid(ym: string): string[] {
  const first = `${ym}-01`;
  const dow = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const start = addDays(first, -dow);
  const days: string[] = [];
  for (let i = 0; i < 42; i++) days.push(addDays(start, i));
  let last = 0;
  days.forEach((x, i) => {
    if (x.slice(0, 7) === ym) last = i;
  });
  return days.slice(0, Math.ceil((last + 1) / 7) * 7);
}
export const weekOf = (d: string) => {
  const dow = (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => addDays(d, i - dow));
};
export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
export const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
export const shiftMonth = (ym: string, n: number) => {
  const [y, m] = ym.split("-").map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
};
export const daysAway = (d: string | null) => dayDiff(d);

export function Field({
  label,
  htmlFor,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="mb-1 block text-xs font-medium text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}
