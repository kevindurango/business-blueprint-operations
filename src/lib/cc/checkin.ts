// Daily check-in lines: similar tasks become one line, and dates are left out.
// e.g. "Update the TeamBrain database · Wed, 2 Dec" and "… · Wed, 16 Dec" → "- Update the TeamBrain database";
//      "Social post: 1 week" / "Social post: 3 days" stay separate (different wording), but
//      "Social media post: 1 of 4" … "4 of 4" → "- Social media post".

const MONTH = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*";
const DAY = "(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*";
const PATTERNS: RegExp[] = [
  // " · Wed, 2 Dec", " – Thu, 18 Feb 2027", " · 4 Jan"
  new RegExp(
    `\\s*[·•|–—-]\\s*(?:${DAY},?\\s+)?\\d{1,2}\\s+${MONTH}(?:\\s+\\d{4})?(?:\\s*[–-]\\s*(?:${DAY},?\\s+)?\\d{1,2}\\s+${MONTH}(?:\\s+\\d{4})?)?\\s*$`,
    "i",
  ),
  // dates left inside the text: "Wed, 2 Dec 2026", "2 Dec", "2026-12-02", "02/12/2026"
  new RegExp(`\\b(?:${DAY},?\\s+)?\\d{1,2}\\s+${MONTH}(?:\\s+\\d{4})?\\b`, "gi"),
  /\b\d{4}-\d{2}-\d{2}\b/g,
  /\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g,
  // "1 of 4", "week 2 of 4"
  /:?\s*\(?(?:week\s+)?\d+\s+of\s+\d+\)?/gi,
];

/** A task title without its dates and "n of m" counters, tidied up. */
/** The date a title ends with ("Mon, 4 Jan" from "Set up the event · Mon, 4 Jan"), if any. */
export function titleDate(title: string): string | null {
  const m = title.match(PATTERNS[0]) ?? title.match(FOR_DATE);
  return m ? m[0].replace(/^\s*[·•|–—-]?\s*(?:(?:for|on|by)\s+)?/i, "").trim() : null;
}

// " · for Mon 21 Dec", " for 4 Jan": a date at the end after "for", "on" or "by".
const FOR_DATE = new RegExp(
  `\\s*[·•|–—-]?\\s*(?:for|on|by)\\s+(?:${DAY},?\\s+)?\\d{1,2}\\s+${MONTH}(?:\\s+\\d{4})?\\s*$`,
  "i",
);

export function checkinTitle(title: string): string {
  let t = title;
  for (const re of PATTERNS) t = t.replace(re, "");
  return t
    .replace(/\s*[·•|–—-]\s*$/, "") // a separator left at the end
    .replace(/\(\s*\)/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/[\s:,]+$/, "")
    .replace(/\s+(?:by|on|due|from|until|before|after|for)$/i, "") // "Send the report by <date>" → "Send the report"
    .replace(/\s*[·•|–—-]\s*$/, "") // "Newsletter: graphics · for <date>" leaves a separator again
    .trim();
}

/** One "- " line per distinct task (first one wins the wording; order kept). */
export function checkinLines(titles: string[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of titles) {
    const t = checkinTitle(raw) || raw.trim();
    const k = t.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(`- ${t}`);
  }
  return out.join("\n");
}
