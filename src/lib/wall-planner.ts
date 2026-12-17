import { format, getDaysInMonth } from "date-fns";
import { categoryById, categoryOn, colorOn, seriesIdOf, type CalendarEvent } from "@/lib/events";
import { textThemeFor } from "@/lib/event-categories";
import { cityLabel } from "@/lib/day-order";
import { teamKindOf } from "@/lib/calendar-views";
import { teamAppearance, teamFirstName } from "@/lib/team-presentation";
import {
  DOT_CATEGORIES,
  NO_LABEL_CATEGORIES,
  PLANNER_COLS,
  PLANNER_WEEKDAYS,
  closedRun,
  isoOf,
  labelSegment,
  monthOffset,
  runLength,
  type ByDate,
} from "@/lib/year-planner";

/* The downloadable Wall Planner: one A4 landscape page laid out like the printed Pages planner.
   Header (logo · calendar name · year and "Updated" date), a row of colour keys, the 12-month weekday-aligned
   grid, then any remaining colour keys. Drawn on a canvas at print resolution with fixed light colours, so the
   download looks the same whatever the screen size or theme. The colour and label rules are the Year view's. */

/** A colour key: a fixed colour, or a CSS class the team calendar colours with. */
export interface LegendItem {
  label: string;
  color?: string;
  appearance?: string;
  text?: "light" | "dark";
}

export interface WallPlannerInput {
  title: string;
  year: number;
  byDate: ByDate;
  legend: LegendItem[];
  logoUrl: string;
  absences?: ByDate;
  travelLines?: ByDate;
  closures?: ByDate;
  updated?: Date;
}

// Layout in "reference units": the page is 792 × 560 (A4 landscape), scaled up to print resolution.
const REF_W = 792;
const REF_H = 560;
const PX_W = 3508; // A4 landscape at 300 dpi
const PX_H = 2480;
const S = PX_W / REF_W;

// Colours as on the printed planner.
const NAVY = "#00254C";
const YEAR_BLUE = "#2D6199";
const GREEN = "#7CB848";
const GRID = "#7FA8D0"; // blue grid lines
const HEAD_BG = "#CADDF0"; // weekday row and month column
const HEAD_INK = "#3F74AE";
const CLOSED = "#4A5058";
const OUTSIDE = "#E6E6E6";
const DAY_INK = "#333333";
const DARK_INK = "#1F2A30";
/** DIN Pro, the brand font: self-hosted files in /public/fonts if present, otherwise the copy installed on the
 *  computer (as on the Macs the printed planner is made on), then other DIN versions, then Barlow. */
const DIN =
  '"BB DIN Pro", "DIN Pro", "DINPro", "DIN Next LT Pro", "D-DIN", "DIN Alternate", Barlow, "Helvetica Neue", Arial, sans-serif';
const DIN_FILES: [string, string][] = [
  ["400", "/fonts/DINPro-Regular.woff2"],
  ["500", "/fonts/DINPro-Medium.woff2"],
  ["700", "/fonts/DINPro-Bold.woff2"],
];

/** Loads self-hosted DIN Pro files when the site has them (public/fonts); quietly skipped when it doesn't. */
async function loadDin() {
  if (typeof FontFace === "undefined") return;
  await Promise.all(
    DIN_FILES.map(async ([weight, url]) => {
      try {
        const face = new FontFace("BB DIN Pro", `url(${url})`, { weight });
        await face.load();
        document.fonts.add(face);
      } catch {
        /* not uploaded: the installed DIN Pro (or the next font) is used */
      }
    }),
  );
}

/** Letter-spaced text (labels like "C O N F E R E N C E" on the printed planner). */
function setSpacing(ctx: CanvasRenderingContext2D, px: number) {
  (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${px}px`;
}

const M = 14; // page margin
const LEGEND_COLS = 10;
const GAP = 5;

async function loadImage(url: string) {
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = url;
    await img.decode();
    return img;
  } catch {
    return null;
  }
}

/** Real colours for team entries (their colours come from CSS classes). */
function teamColors(e: CalendarEvent, cache: Map<string, { bg: string; ink: string }>) {
  return classColors(teamAppearance(e), cache);
}
function classColors(cls: string, cache: Map<string, { bg: string; ink: string }>) {
  const hit = cache.get(cls);
  if (hit) return hit;
  const el = document.createElement("span");
  el.className = cls;
  el.style.position = "absolute";
  el.style.visibility = "hidden";
  document.body.appendChild(el);
  const st = getComputedStyle(el);
  const out = { bg: st.backgroundColor || "#ddd", ink: st.color || DARK_INK };
  el.remove();
  cache.set(cls, out);
  return out;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width <= maxW || !line) line = next;
    else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = fit(ctx, `${kept[maxLines - 1]} ${lines.slice(maxLines).join(" ")}`, maxW);
    return kept;
  }
  return lines.map((l) => fit(ctx, l, maxW));
}

/** Cut text to width with "…". */
function fit(ctx: CanvasRenderingContext2D, text: string, maxW: number) {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

export async function renderWallPlanner(input: WallPlannerInput): Promise<HTMLCanvasElement> {
  const { year, byDate: fullByDate } = input;
  await loadDin();
  await Promise.all(
    [`700 40px ${DIN}`, `500 20px ${DIN}`, `400 20px ${DIN}`].map((f) =>
      document.fonts?.load(f).catch(() => null),
    ),
  );
  const logo = await loadImage(input.logoUrl);

  const canvas = document.createElement("canvas");
  canvas.width = PX_W;
  canvas.height = PX_H;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(S, S);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, REF_W, REF_H);
  ctx.textBaseline = "alphabetic";

  // ---- Header ----
  if (logo) {
    const h = 34;
    ctx.drawImage(logo, M, 14, (logo.naturalWidth / logo.naturalHeight) * h, h);
  }
  ctx.fillStyle = GREEN;
  ctx.textAlign = "center";
  ctx.font = `400 32px ${DIN}`;
  setSpacing(ctx, 1.2);
  const name = input.title.replace(/\s+calendar$/i, "").trim() || input.title;
  ctx.fillText(fit(ctx, name.toUpperCase(), 330), REF_W / 2, 46);
  setSpacing(ctx, 0);
  // Year, with the "Updated" date centred under it.
  ctx.fillStyle = YEAR_BLUE;
  ctx.font = `700 42px ${DIN}`;
  const yearMid = REF_W - M - ctx.measureText(String(year)).width / 2;
  ctx.fillText(String(year), yearMid, 47);
  ctx.fillStyle = "#111";
  ctx.font = `700 6.5px ${DIN}`;
  ctx.fillText(`Updated ${format(input.updated ?? new Date(), "d MMM yyyy")}`, yearMid, 56);

  // ---- Colour keys ----
  const keyCache = new Map<string, { bg: string; ink: string }>();
  const keyColors = (c: LegendItem) => {
    // Drawn specially in the grid (not as a fill), so their keys match how they look there.
    if (c.appearance === "team-closed") return { bg: CLOSED, ink: "#fff" };
    if (c.appearance === "team-dale") return { bg: NAVY, ink: "#fff" };
    if (c.appearance) {
      const k = classColors(c.appearance, keyCache);
      return /rgba\(0, 0, 0, 0\)|transparent/.test(k.bg) ? { bg: "#EEF1F4", ink: DARK_INK } : k;
    }
    const bg = c.color ?? "#ccc";
    const light = c.text ?? (/^#[0-9a-f]{3,6}$/i.test(bg) ? textThemeFor(bg) : "dark");
    return { bg, ink: light === "light" ? "#fff" : DARK_INK };
  };
  const drawKeys = (cats: LegendItem[], y: number, h: number, perRow = LEGEND_COLS) => {
    const w = (REF_W - 2 * M - (perRow - 1) * GAP) / perRow;
    cats.forEach((c, i) => {
      const x = M + (i % perRow) * (w + GAP);
      const yy = y + Math.floor(i / perRow) * (h + GAP);
      const { bg, ink } = keyColors(c);
      ctx.fillStyle = bg;
      ctx.fillRect(x, yy, w, h);
      ctx.strokeStyle = "rgba(0,0,0,0.18)";
      ctx.lineWidth = 0.5;
      ctx.strokeRect(x, yy, w, h);
      ctx.fillStyle = ink;
      ctx.textAlign = "left";
      // The whole name: a smaller size (and a third line) before it's ever cut short.
      let size = 8;
      let lines: string[] = [];
      for (const [sz, max] of [
        [8, 2],
        [7.2, 2],
        [6.6, 3],
        [6, 3],
      ] as const) {
        size = sz;
        ctx.font = `400 ${sz}px ${DIN}`;
        lines = wrap(ctx, c.label, w - 8, max);
        if (!lines.some((l) => l.endsWith("…"))) break;
      }
      const lh = size * 1.18;
      const top = yy + h / 2 - (lines.length * lh) / 2 + size * 0.9;
      lines.forEach((l, li) => ctx.fillText(l, x + 4, top + li * lh));
    });
  };
  const legend = input.legend;
  const topKeys = legend.slice(0, LEGEND_COLS);
  const bottomKeys = legend.slice(LEGEND_COLS);
  // Keys that don't fit across the top go along the bottom: one row of up to 10, or more rows (the grid makes room).
  const KEY_H = 32;
  const bottomRows = Math.ceil(bottomKeys.length / LEGEND_COLS);
  const bottomKeyH = bottomRows > 1 ? 26 : KEY_H;
  const bottomH = bottomRows ? bottomRows * bottomKeyH + (bottomRows - 1) * GAP : 0;
  if (topKeys.length) drawKeys(topKeys, 66, KEY_H);

  // ---- Grid ----
  const gridTop = topKeys.length ? 108 : 68;
  const headH = 11;
  const labelW = 24;
  const gridBottom = REF_H - M - (bottomRows ? bottomH + 8 : 0);
  const rowH = (gridBottom - gridTop - headH) / 12;
  const colW = (REF_W - 2 * M - labelW) / PLANNER_COLS;
  const x0 = M + labelW;

  // Weekday row: each name in its own light-blue cell, part of the grid (corner cell included).
  ctx.fillStyle = HEAD_BG;
  ctx.fillRect(M, gridTop, REF_W - 2 * M, headH);
  ctx.textAlign = "center";
  ctx.fillStyle = HEAD_INK;
  ctx.font = `500 5.4px ${DIN}`;
  setSpacing(ctx, 0.3);
  for (let c = 0; c < PLANNER_COLS; c++)
    ctx.fillText(PLANNER_WEEKDAYS[c % 7].toUpperCase(), x0 + c * colW + colW / 2, gridTop + 7.4);
  setSpacing(ctx, 0);

  // Bands vs dots, as on screen.
  const isDot = (e: CalendarEvent, d: string) =>
    DOT_CATEGORIES.has(categoryOn(e, d)) || DOT_CATEGORIES.has(e.category);
  const bands: ByDate = {};
  const dots: ByDate = {};
  for (const [d, list] of Object.entries(fullByDate)) {
    bands[d] = list.filter((e) => !isDot(e, d));
    dots[d] = list.filter((e) => isDot(e, d));
  }
  const teamCache = new Map<string, { bg: string; ink: string }>();
  const inkOf = (e: CalendarEvent, k: string) => {
    if (teamKindOf(e)) return teamColors(e, teamCache).ink;
    const cat = categoryById[categoryOn(e, k)] ?? categoryById[e.category];
    return cat?.text === "light" ? "#fff" : DARK_INK;
  };
  const labels: {
    text: string;
    x: number;
    y: number;
    w: number;
    h: number;
    ink: string;
    upper: boolean;
    lines: number;
  }[] = [];

  for (let m = 0; m < 12; m++) {
    const y = gridTop + headH + m * rowH;
    const offset = monthOffset(year, m);
    const total = getDaysInMonth(new Date(year, m, 1));
    // Month name in its light-blue cell, at the top like the day numbers.
    ctx.fillStyle = HEAD_BG;
    ctx.fillRect(M, y, labelW, rowH);
    ctx.fillStyle = HEAD_INK;
    ctx.textAlign = "center";
    ctx.font = `500 5.8px ${DIN}`;
    setSpacing(ctx, 0.3);
    ctx.fillText(format(new Date(year, m, 1), "MMM").toUpperCase(), M + labelW / 2, y + 7.4);
    setSpacing(ctx, 0);

    for (let col = 0; col < PLANNER_COLS; col++) {
      const x = x0 + col * colW;
      const day = col - offset + 1;
      if (day < 1 || day > total) {
        ctx.fillStyle = OUTSIDE;
        ctx.fillRect(x, y, colW, rowH);
        continue;
      }
      const k = isoOf(year, m, day);
      const list = bands[k] ?? [];
      const closed = !!input.closures?.[k]?.length;
      const bandH = closed ? rowH / 2 : rowH;
      // Colour bands: each event an equal share of the cell.
      list.forEach((e, i) => {
        ctx.fillStyle = teamKindOf(e) ? teamColors(e, teamCache).bg : colorOn(e, k);
        ctx.fillRect(x, y + (bandH * i) / list.length, colW, bandH / list.length);
      });
      if (closed) {
        ctx.fillStyle = CLOSED;
        ctx.fillRect(x, y + rowH / 2, colW, rowH / 2);
        if (day === 1 || !input.closures?.[isoOf(year, m, day - 1)]?.length)
          labels.push({
            text: "OFFICE CLOSED",
            x,
            y: y + rowH / 2,
            w: closedRun(input.closures!, year, m, day, total) * colW,
            h: rowH / 2,
            ink: "#fff",
            upper: true,
            lines: 1,
          });
      }
      if (input.travelLines?.[k]?.length) {
        ctx.fillStyle = NAVY;
        ctx.fillRect(x, y + rowH - 1.1, colW, 1.1);
      }
      // Labels (drawn after the grid lines, so a span crosses the day borders cleanly).
      const numH = 9;
      const band = (bi: number, n: number) =>
        bi === 0
          ? { top: y + numH, h: Math.max(6, bandH / n - numH) }
          : { top: y + (bandH * bi) / n, h: bandH / n };
      list.forEach((e, i) => {
        if (teamKindOf(e)) {
          const starts =
            day === 1 ||
            !(bands[isoOf(year, m, day - 1)] ?? []).some((o) => seriesIdOf(o) === seriesIdOf(e));
          if (!starts) return;
          const b = band(i, list.length);
          labels.push({
            text: teamFirstName(e),
            x,
            y: b.top,
            w: runLength(e, bands, year, m, day, total) * colW,
            h: b.h,
            ink: inkOf(e, k),
            upper: false,
            lines: 1,
          });
          return;
        }
        const seg =
          e.short &&
          !NO_LABEL_CATEGORIES.has(categoryOn(e, k)) &&
          !NO_LABEL_CATEGORIES.has(e.category)
            ? labelSegment(e, bands, year, m, day, total)
            : null;
        if (seg) {
          if (seg.start !== day) return;
          const b = band(seg.i, seg.n);
          labels.push({
            text: e.short!,
            x,
            y: b.top,
            w: seg.len * colW,
            h: b.h,
            ink: inkOf(e, k),
            upper: true,
            lines: seg.i === 0 && seg.n > 2 ? 1 : 2,
          });
        } else {
          const city = cityLabel(e);
          if (!city) return;
          const b = band(i, list.length);
          labels.push({
            text: city,
            x,
            y: b.top,
            w: colW,
            h: b.h,
            ink: inkOf(e, k),
            upper: false,
            lines: 1,
          });
        }
      });
      // Day number (with a ring when someone's away, and dots for dot-style events).
      const top = list[0];
      ctx.fillStyle = top ? inkOf(top, k) : DAY_INK;
      ctx.textAlign = "center";
      ctx.font = `400 5.8px ${DIN}`;
      ctx.fillText(String(day), x + colW / 2, y + 7);
      if (input.absences?.[k]?.length) {
        ctx.strokeStyle = top ? inkOf(top, k) : DAY_INK;
        ctx.lineWidth = 0.5;
        ctx.beginPath();
        ctx.arc(x + colW / 2, y + 5, 3.8, 0, Math.PI * 2);
        ctx.stroke();
      }
      (dots[k] ?? []).forEach((e, di) => {
        ctx.fillStyle = colorOn(e, k);
        ctx.beginPath();
        ctx.arc(x + colW / 2 + 6 + di * 3, y + 4.2, 1.2, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  }

  // Grid lines: every cell boxed in blue, the weekday row and month column included.
  ctx.strokeStyle = GRID;
  ctx.lineWidth = 0.7;
  const line = (ax: number, ay: number, bx: number, by: number) => {
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  };
  line(M, gridTop, REF_W - M, gridTop);
  for (let m = 0; m <= 12; m++) {
    const y = gridTop + headH + m * rowH;
    line(M, y, REF_W - M, y);
  }
  line(M, gridTop, M, gridBottom);
  for (let c = 0; c <= PLANNER_COLS; c++) {
    const x = x0 + c * colW;
    line(x, gridTop, x, gridBottom);
  }

  // Labels on top.
  for (const l of labels) {
    ctx.fillStyle = l.ink;
    ctx.textAlign = "center";
    const size = l.upper ? 5.4 : 5.2;
    ctx.font = `500 ${size}px ${DIN}`;
    // Spanning labels are letter-spaced capitals, as on the printed planner (tighter when space is short).
    const text = l.upper ? l.text.toUpperCase() : l.text;
    setSpacing(ctx, 0);
    const lh = size + 1;
    const maxLines = Math.max(1, Math.min(l.lines, Math.floor(l.h / lh)));
    const lines = maxLines > 1 ? wrap(ctx, text, l.w - 3, maxLines) : [fit(ctx, text, l.w - 3)];
    const startY = l.y + l.h / 2 - (lines.length * lh) / 2 + size * 0.85;
    lines.forEach((t, i) => {
      // Spread the letters into whatever room is left (up to the printed planner's wide spacing).
      const gaps = Math.max(1, t.length);
      const room = l.w - 4 - ctx.measureText(t).width;
      const spacing = l.upper ? Math.max(0, Math.min(1.6, room / gaps)) : 0;
      setSpacing(ctx, spacing);
      // Letter spacing adds space after the last letter too: nudge left by half of it to stay centred.
      ctx.fillText(t, l.x + l.w / 2 + spacing / 2, startY + i * lh);
      setSpacing(ctx, 0);
    });
  }
  setSpacing(ctx, 0);

  // Remaining colour keys along the bottom.
  if (bottomRows) drawKeys(bottomKeys, gridBottom + 8, bottomKeyH);
  return canvas;
}

/** Draws the Wall Planner and saves it as a one-page A4 landscape PDF. */
export async function downloadWallPlannerPdf(input: WallPlannerInput, fileName: string) {
  const [canvas, { jsPDF }] = await Promise.all([renderWallPlanner(input), import("jspdf")]);
  const pdf = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const w = pdf.internal.pageSize.getWidth();
  const h = pdf.internal.pageSize.getHeight();
  pdf.addImage(canvas.toDataURL("image/jpeg", 0.95), "JPEG", 0, 0, w, h);
  pdf.save(fileName);
}
