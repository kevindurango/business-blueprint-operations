// Keyboard shortcuts for the Command Centre (ignored while typing in a box):
//   g then h / p / e / t / m / s   Home, Projects, Events, Team, Marketing, Setup (admins)
//   /                              Search (pages, tasks, projects, people)
//   n                              New on this page (New project, New content, Upload content)
//   ?                              This list
import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CC_SECTIONS } from "@/components/AppSidebar";
import type { AdminTab } from "./context";

const GO: Record<string, (typeof CC_SECTIONS)[number]["id"]> = {
  h: "home",
  p: "projects",
  e: "events",
  t: "team",
  m: "marketing",
  s: "setup",
};

const typing = (el: EventTarget | null) => {
  const t = el as HTMLElement | null;
  if (!t) return false;
  return (
    t.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) ||
    !!t.closest("[role=dialog],[role=menu],[cmdk-root]")
  );
};

const Key = ({ children }: { children: React.ReactNode }) => (
  <kbd className="inline-grid min-w-6 place-items-center rounded-md border border-border bg-muted px-1.5 py-0.5 font-mono text-xs">
    {children}
  </kbd>
);

export function Shortcuts({ admin, onGo }: { admin: boolean; onGo: (tab: AdminTab) => void }) {
  const [help, setHelp] = useState(false);
  useEffect(() => {
    let pendingG = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      const k = e.key.toLowerCase();
      if (pendingG && Date.now() - pendingG < 1200 && admin && GO[k]) {
        const sec = CC_SECTIONS.find((s) => s.id === GO[k]);
        pendingG = 0;
        if (sec) {
          e.preventDefault();
          onGo(sec.items[0][0]);
        }
        return;
      }
      pendingG = 0;
      if (k === "g" && admin) pendingG = Date.now();
      else if (e.key === "/") {
        e.preventDefault();
        window.dispatchEvent(new Event("cc-open-search"));
      } else if (e.key === "?") {
        e.preventDefault();
        setHelp(true);
      } else if (k === "n") {
        const btn = [...document.querySelectorAll<HTMLElement>("[data-shortcut-new]")].find(
          (b) => b.offsetParent !== null,
        );
        if (btn) {
          e.preventDefault();
          btn.click();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [admin, onGo]);

  const rows: [React.ReactNode, string][] = [
    ...(admin
      ? (Object.entries(GO).map(([k, id]) => [
          <>
            <Key>g</Key> <Key>{k}</Key>
          </>,
          `Go to ${CC_SECTIONS.find((s) => s.id === id)?.label}`,
        ]) as [React.ReactNode, string][])
      : []),
    [<Key key="/">/</Key>, "Search pages, tasks, projects and people"],
    [<Key key="n">n</Key>, "New on this page (project, content, upload)"],
    [<Key key="ctrlk">Ctrl K</Key>, "Search (also ⌘K on a Mac)"],
    [<Key key="?">?</Key>, "Show these shortcuts"],
  ];
  return (
    <Dialog open={help} onOpenChange={setHelp}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>
            They work anywhere in the Command Centre, except while typing.
          </DialogDescription>
        </DialogHeader>
        <ul className="divide-y divide-border text-sm">
          {rows.map(([keys, what], i) => (
            <li key={i} className="flex items-center justify-between gap-3 py-2">
              <span>{what}</span>
              <span className="flex shrink-0 items-center gap-1">{keys}</span>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
