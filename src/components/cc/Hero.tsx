// The navy→blue header band (style guide gradient). Each page puts its title, subtitle, actions and (on Team
// overview) its numbers into the band with <PageHero>; the page's cards then overlap the bottom of the band.
import { createContext, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

const SlotCtx = createContext<HTMLElement | null>(null);

export function HeroSlotProvider({
  el,
  children,
}: {
  el: HTMLElement | null;
  children: ReactNode;
}) {
  return <SlotCtx.Provider value={el}>{children}</SlotCtx.Provider>;
}

/** The band's page area: rendered by the shell, filled by the page. */
export function useHeroSlot() {
  return useState<HTMLElement | null>(null);
}

export function PageHero({
  eyebrow,
  title,
  sub,
  action,
  children,
  compact,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  action?: ReactNode;
  /** Extra content in the band, e.g. the numbers on Team overview. */
  children?: ReactNode;
  /** A smaller title so the content starts higher up: the default for working pages. Greeting pages (Home,
   *  a team member's own page) pass compact={false}. */
  compact?: boolean;
}) {
  compact = compact ?? true;
  const el = useContext(SlotCtx);
  const content = (
    <div className={compact ? "pt-3 sm:pt-4" : "pt-6 sm:pt-8"}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          {eyebrow && <p className="bb-heading mb-1 text-sm text-[#9cc5e6]">{eyebrow}</p>}
          <h1
            className={cn(
              "bb-title text-white",
              compact ? "text-[26px] sm:text-[32px]" : "text-[34px] sm:text-[46px]",
            )}
          >
            {title}
          </h1>
          {sub && (
            <div
              className={cn(
                "mt-1 text-sm text-[#bcd7ee]",
                compact ? "sm:text-sm" : "sm:text-[15px]",
              )}
            >
              {sub}
            </div>
          )}
        </div>
        {action && <div className="flex flex-wrap gap-2">{action}</div>}
      </div>
      {children && <div className="mt-6">{children}</div>}
    </div>
  );
  // Before the band is mounted (first paint), show the title in place so nothing jumps or disappears.
  return el ? createPortal(content, el) : <div className="cc-hero-fallback">{content}</div>;
}

/** A number tile in the band: glassy, or solid red for "Overdue" when there's any. */
export function HeroKpi({ label, value, tone }: { label: string; value: number; tone?: "bad" }) {
  const alert = tone === "bad" && value > 0;
  return (
    <div
      className={cn(
        "rounded-2xl border p-4 backdrop-blur-sm",
        alert
          ? "border-[var(--bb-orange-deep)] bg-[var(--bb-orange-deep)] shadow-[0_8px_24px_rgba(241,91,67,0.35)]"
          : "border-white/15 bg-white/10",
      )}
    >
      <div
        className={cn(
          "bb-num text-4xl tabular-nums",
          value === 0 && !alert ? "text-white/45" : "text-white",
        )}
      >
        {value}
      </div>
      <div className={cn("mt-1 text-xs", alert ? "text-white" : "text-[#cfe3f3]")}>{label}</div>
    </div>
  );
}
