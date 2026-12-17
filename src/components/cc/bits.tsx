import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { late } from "@/lib/cc/compute";
import { PRIORITY_LABEL, STATUS_LABEL, type Task, type TaskStatus } from "@/lib/cc/types";

const STATUS_CLASS: Record<TaskStatus, string> = {
  not_started: "bg-muted text-muted-foreground",
  in_progress: "cc-tone-progress",
  blocked: "cc-tone-bad",
  done: "cc-tone-done",
};

export function Pill({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-[22px] items-center whitespace-nowrap rounded-full px-2 text-[11px] font-semibold leading-none",
        className,
      )}
    >
      {children}
    </span>
  );
}

export const StatusPill = ({ status }: { status: TaskStatus }) => (
  <Pill className={STATUS_CLASS[status]}>{STATUS_LABEL[status]}</Pill>
);

export function PriorityPill({ t }: { t: Task }) {
  if (t.priority === "normal") return null;
  const cls =
    t.priority === "critical"
      ? "cc-tone-solid-bad"
      : t.priority === "high"
        ? "cc-tone-warn"
        : "bg-muted text-muted-foreground";
  return <Pill className={cls}>{PRIORITY_LABEL[t.priority]}</Pill>;
}

export function DuePill({ t, text }: { t: Task; text: string }) {
  if (t.status === "done") return null;
  return (
    <Pill
      className={
        // Overdue stands out most; past dates that only need confirming are a step quieter.
        late(t)
          ? t.needs_confirmation
            ? "cc-tone-warn"
            : "cc-tone-solid-bad font-bold"
          : "border border-border text-muted-foreground"
      }
    >
      {text}
    </Pill>
  );
}

/** A count beside a heading, e.g. "Needs your attention (46)". */
export const CountBadge = ({ n }: { n: number }) => (
  <span className="ml-2 inline-flex min-w-6 items-center justify-center rounded-full bg-muted px-2 py-0.5 align-middle font-sans text-xs font-semibold tabular-nums text-muted-foreground">
    {n}
  </span>
);

/** A titled block on a page. Sections are spaced well apart so each one reads as its own group. */
const ACCENT = {
  blue: "bg-[var(--bb-blue)]",
  bad: "bg-[var(--bb-orange-deep)]",
  warn: "bg-[var(--bb-orange-light)]",
  good: "bg-[var(--bb-green)]",
  aqua: "bg-gradient-to-b from-[var(--bb-blue)] to-[var(--bb-aqua)]",
  pink: "bg-[var(--bb-pink)]",
} as const;
export type Accent = keyof typeof ACCENT;

/** A titled block on a page: a white card with a coloured accent bar beside its heading. */
export function Section({
  title,
  count,
  action,
  description,
  children,
  className,
  accent = "blue",
  id,
}: {
  id?: string;
  title: string;
  count?: number;
  action?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
  accent?: Accent;
}) {
  return (
    <section
      id={id}
      className={cn(
        "cc-section mt-6 scroll-mt-4 rounded-2xl bg-card p-4 shadow-[0_10px_30px_rgba(0,37,76,0.08)] sm:p-5",
        className,
      )}
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 gap-3">
          <span
            aria-hidden
            className={cn("mt-1 h-5 w-1.5 shrink-0 rounded-full", ACCENT[accent])}
          />
          <div className="min-w-0">
            <h2 className="bb-heading text-[22px] leading-tight">
              {title}
              {count !== undefined && <CountBadge n={count} />}
            </h2>
            {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
          </div>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Initials in a coloured circle (colour fixed per person). */
const AVATAR = ["#0077C1", "#00BDDD", "#92CB73", "#F89833", "#F3723A", "#FF2F92", "#00254C"];
export function Avatar({ name, size = 28 }: { name: string | null | undefined; size?: number }) {
  const n = name?.trim() || "";
  const initials = n
    ? n
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0])
        .join("")
        .toUpperCase()
    : "?";
  const bg = n
    ? AVATAR[[...n].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR.length]
    : "#CBD5E1";
  return (
    <span
      title={n || "Unassigned"}
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, background: bg, fontSize: Math.round(size * 0.38) }}
    >
      {initials}
    </span>
  );
}

export function Card({
  children,
  className,
  onClick,
}: {
  children: ReactNode;
  className?: string;
  onClick?: () => void;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-[#E7ECF2] bg-card p-4 shadow-[0_6px_18px_rgba(0,37,76,0.05)]",
        onClick &&
          "cursor-pointer transition hover:border-primary/50 hover:shadow-[0_10px_26px_rgba(0,37,76,0.1)]",
        className,
      )}
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
    >
      {children}
    </div>
  );
}

export function Kpi({ label, value, tone }: { label: string; value: number; tone?: "bad" }) {
  // Zero is quiet, so the numbers that need a look stand out.
  return (
    <div
      className={cn(
        "rounded-xl border bg-card p-4",
        tone === "bad" && value > 0
          ? "border-[var(--bb-orange-deep)] bg-[color-mix(in_srgb,var(--bb-orange-deep)_8%,white)]"
          : "border-border",
      )}
    >
      <div
        className={cn(
          "font-display text-3xl font-semibold tabular-nums",
          value === 0 && "text-muted-foreground/60",
          tone === "bad" && value > 0 && "text-[var(--bb-bad-ink)]",
        )}
      >
        {value}
      </div>
      <div className="mt-1 text-xs text-muted-foreground">{label}</div>
    </div>
  );
}

/** Stacked bar of task statuses. */
export function StatusBar({
  c,
}: {
  c: { done: number; in_progress: number; blocked: number; not_started: number; total: number };
}) {
  if (!c.total) return <div className="h-2 rounded-full bg-muted" />;
  const seg = (n: number, cls: string) =>
    n ? <div className={cls} style={{ width: `${(n / c.total) * 100}%` }} /> : null;
  return (
    <div className="flex h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
      {seg(c.done, "bg-[var(--bb-green)]")}
      {seg(c.in_progress, "bg-[var(--bb-aqua)]")}
      {seg(c.blocked, "bg-[var(--bb-orange-deep)]")}
      {seg(c.not_started, "bg-slate-300 dark:bg-slate-600")}
    </div>
  );
}

export const LOAD_CLASS = {
  none: "text-muted-foreground",
  light: "text-[var(--bb-good-ink)]",
  mod: "text-[var(--bb-blue-ink)]",
  heavy: "text-[var(--bb-bad-ink)]",
} as const;
export const LOAD_BAR = {
  none: "bg-slate-300",
  light: "bg-[var(--bb-green)]",
  mod: "bg-[var(--bb-blue)]",
  heavy: "bg-[var(--bb-orange-deep)]",
} as const;

/** Grey placeholder shapes in the page's layout while data loads. */
/** Grey placeholder blocks in the shape of a page's content, while a page or its data loads (instead of "Loading…"). */
export function ContentSkeleton({ label = "Loading" }: { label?: string }) {
  const block = "animate-pulse rounded-md bg-muted";
  return (
    <div role="status" aria-label={label} className="mt-2 space-y-4">
      <div className="rounded-2xl border border-border bg-card p-5">
        <div className={cn(block, "h-5 w-48")} />
        <div className={cn(block, "mt-3 h-3 w-72 max-w-full")} />
        <div className="mt-5 space-y-3">
          {[92, 78, 85, 64].map((w, i) => (
            <div key={i} className="flex items-center gap-3">
              <div className={cn(block, "size-4 shrink-0 rounded-full")} />
              <div className={cn(block, "h-4")} style={{ width: `${w}%` }} />
            </div>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="rounded-2xl border border-border bg-card p-5">
            <div className={cn(block, "h-4 w-40")} />
            <div className={cn(block, "mt-3 h-3 w-full")} />
            <div className={cn(block, "mt-2 h-3 w-2/3")} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function LoadingPage({ label = "Loading" }: { label?: string }) {
  const block = "animate-pulse rounded-md bg-muted";
  return (
    <div role="status" aria-label={label}>
      <div className={cn(block, "h-3 w-24")} />
      <div className={cn(block, "mt-3 h-8 w-64")} />
      <div className={cn(block, "mt-3 h-4 w-80 max-w-full")} />
      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="rounded-xl border border-border bg-card p-4">
            <div className={cn(block, "h-7 w-10")} />
            <div className={cn(block, "mt-2 h-3 w-20")} />
          </div>
        ))}
      </div>
      <div className="mt-8 divide-y divide-border rounded-xl border border-border bg-card">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="p-4">
            <div className={cn(block, "h-4 w-1/2")} />
            <div className={cn(block, "mt-2 h-3 w-1/3")} />
          </div>
        ))}
      </div>
      <span className="sr-only">{label}…</span>
    </div>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => (
  <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
    {children}
  </p>
);

export const fieldClass =
  "h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm shadow-xs transition-colors focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-50";
/** Toolbars and rows: same look as a form field, one step shorter (matches small buttons). */
export const compactFieldClass = fieldClass.replace("h-9 w-full", "h-8 w-auto");
export const Label = ({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) => (
  <label htmlFor={htmlFor} className="mb-1 block text-xs font-medium text-muted-foreground">
    {children}
  </label>
);
