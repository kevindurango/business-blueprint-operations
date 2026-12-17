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

const NAVY = "#00254C";
const YEAR_BLUE = "#1E5A8C";
const GREEN = "#8CC152";
const GRID = "#B9C1CA";
const CLOSED = "#4A5058";
const OUTSIDE = "#E3E7EC";
const MONTH_BG = "#D9DEE5";
const DARK_INK = "#1F2A30";
const COND = '"Barlow Condensed", "Arial Narrow", sans-serif';
const SANS = 'Barlow, "Helvetica Neue", Arial, sans-serif';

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
  await Promise.all(
    [
      `800 40px ${COND}`,
      `700 20px ${COND}`,
      `500 20px ${COND}`,
      `600 20px ${SANS}`,
      `500 20px ${SANS}`,
    ].map((f) => document.fonts?.load(f).catch(() => null)),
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
    const h = 30;
    ctx.drawImage(logo, M, 16, (logo.naturalWidth / logo.naturalHeight) * h, h);
  }
  ctx.fillStyle = GREEN;
  ctx.textAlign = "center";
  ctx.font = `500 36px ${COND}`;
  const name = input.title.replace(/\s+calendar$/i, "").trim() || input.title;
  ctx.fillText(fit(ctx, name.toUpperCase(), 330), REF_W / 2, 46);
  ctx.textAlign = "right";
  ctx.fillStyle = YEAR_BLUE;
  ctx.font = `800 46px ${COND}`;
  ctx.fillText(String(year), REF_W - M, 46);
  ctx.fillStyle = "#333";
  ctx.font = `500 7.5px ${SANS}`;
  ctx.fillText(`Updated ${format(input.updated ?? new Date(), "d MMM yyyy")}`, REF_W - M, 57);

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
      ctx.strokeStyle = "rgba(0,0,0,0.12)";
      ctx.lineWidth = 0.4;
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
        ctx.font = `600 ${sz}px ${SANS}`;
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
  const gridTop = topKeys.length ? 106 : 68;
  const headH = 11;
  const labelW = 36;
  const gridBottom = REF_H - M - (bottomRows ? bottomH + 8 : 0);
  const rowH = (gridBottom - gridTop - headH) / 12;
  const colW = (REF_W - 2 * M - labelW) / PLANNER_COLS;
  const x0 = M + labelW;

  ctx.textAlign = "center";
  ctx.fillStyle = NAVY;
  ctx.font = `700 5.6px ${COND}`;
  for (let c = 0; c < PLANNER_COLS; c++)
    ctx.fillText(PLANNER_WEEKDAYS[c % 7].toUpperCase(), x0 + c * colW + colW / 2, gridTop + 7.8);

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
    ctx.fillStyle = MONTH_BG;
    ctx.fillRect(M, y, labelW, rowH);
    ctx.fillStyle = NAVY;
    ctx.textAlign = "left";
    ctx.font = `700 6.8px ${COND}`;
    ctx.fillText(format(new Date(year, m, 1), "MMM").toUpperCase(), M + 4, y + 9);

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
      ctx.fillStyle = top ? inkOf(top, k) : NAVY;
      ctx.textAlign = "center";
      ctx.font = `600 6px ${SANS}`;
      ctx.fillText(String(day), x + colW / 2, y + 7);
      if (input.absences?.[k]?.length) {
        ctx.strokeStyle = top ? inkOf(top, k) : NAVY;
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

  // Grid lines.
  ctx.strokeStyle = GRID;
  ctx.lineWidth = 0.35;
  for (let m = 0; m <= 12; m++) {
    const y = gridTop + headH + m * rowH;
    ctx.beginPath();
    ctx.moveTo(M, y);
    ctx.lineTo(REF_W - M, y);
    ctx.stroke();
  }
  for (let c = 0; c <= PLANNER_COLS; c++) {
    const x = x0 + c * colW;
    ctx.beginPath();
    ctx.moveTo(x, gridTop + headH);
    ctx.lineTo(x, gridBottom);
    ctx.stroke();
  }
  ctx.strokeStyle = "#8F99A5";
  ctx.lineWidth = 0.6;
  ctx.strokeRect(M, gridTop + headH, REF_W - 2 * M, gridBottom - gridTop - headH);

  // Labels on top.
  for (const l of labels) {
    ctx.fillStyle = l.ink;
    ctx.textAlign = "center";
    const size = l.upper ? 5.6 : 5.4;
    ctx.font = `700 ${size}px ${COND}`;
    const text = l.upper ? l.text.toUpperCase() : l.text;
    const lh = size + 1;
    const maxLines = Math.max(1, Math.min(l.lines, Math.floor(l.h / lh)));
    const lines = maxLines > 1 ? wrap(ctx, text, l.w - 2, maxLines) : [fit(ctx, text, l.w - 2)];
    const startY = l.y + l.h / 2 - (lines.length * lh) / 2 + size * 0.85;
    lines.forEach((t, i) => ctx.fillText(t, l.x + l.w / 2, startY + i * lh));
  }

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
