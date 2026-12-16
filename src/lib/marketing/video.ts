// Small video helpers with no app dependencies (so they can be unit-tested): length text, and who sees and can
// answer a video that was sent back for changes.
import type { MkContent, MkData } from "./data";

/** Videos sent back for changes; for editors, only the ones sent to them (or that they uploaded). */
export function revisionsFor(d: MkData) {
  return d.content
    .filter(
      (c) =>
        c.status === "revisions_required" &&
        !!c.uploaded_by &&
        (d.level !== "editor" || (!!d.me && (c.assignee_id === d.me || c.uploaded_by === d.me))),
    )
    .sort((a, b) => (a.change_due ?? "9999").localeCompare(b.change_due ?? "9999"));
}
/** Can this person upload the revised version? (The editor it was sent to, whoever uploaded it, or a manager.) */
export const canRevise = (d: MkData, c: MkContent) =>
  d.level === "manager" ||
  (d.level === "editor" && !!d.me && (c.assignee_id === d.me || c.uploaded_by === d.me));

/** 75 → "1:15", 3725 → "1:02:05". */
export function fmtDuration(s: number | null | undefined) {
  if (s == null) return "";
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}
