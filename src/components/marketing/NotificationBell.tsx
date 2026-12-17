// The bell in the Command Centre header: Marketing notifications (new uploads for schedulers, scheduled or sent
// back for the uploader). Kept apart from the Marketing screens so the header doesn't load them.
import { useState } from "react";
import { Bell } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { fmtTime } from "@/lib/cc/dates";
import {
  markRead,
  useMarketingLive,
  useNotifications,
  type MkNotification,
} from "@/lib/marketing/data";

const db = supabase as unknown as SupabaseClient;

export function NotificationBell({
  enabled,
  onOpen,
}: {
  enabled: boolean;
  onOpen: (n: MkNotification) => void;
}) {
  useMarketingLive(enabled);
  const q = useNotifications(enabled);
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  if (!enabled) return null;
  const items = q.data ?? [];
  const unread = items.filter((n) => !n.read_at);
  return (
    <>
      <DropdownMenu
        open={open}
        // Opening and closing the list doesn't mark anything read: an item is read when it's clicked, or with
        // "Mark all as read". (Just looking used to clear everything, so new uploads could be missed.)
        onOpenChange={setOpen}
      >
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`Notifications${unread.length ? ` (${unread.length} new)` : ""}`}
            className="relative inline-flex size-8 items-center justify-center rounded-full border border-white/20 text-[#cfe3f3] hover:bg-white/10 hover:text-white"
          >
            <Bell className="size-4" />
            {unread.length > 0 && (
              <span className="absolute -right-1 -top-1 min-w-4 rounded-full bg-[var(--bb-orange-deep)] px-1 text-[10px] font-bold leading-4 text-white">
                {unread.length}
              </span>
            )}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="cc-brand w-80 p-0">
          <div className="border-b border-border px-3 py-2 text-sm font-semibold">
            Notifications
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {items.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => {
                    void markRead([n.id]).then(() => q.refetch());
                    setOpen(false);
                    onOpen(n);
                  }}
                  className={cn(
                    "w-full px-3 py-2 text-left text-sm hover:bg-accent",
                    !n.read_at && "bg-[var(--bb-aqua)]/10",
                  )}
                >
                  <span className="block">{n.text}</span>
                  <span className="text-xs text-muted-foreground">{fmtTime(n.created_at)}</span>
                </button>
              </li>
            ))}
            {!items.length && (
              <li className="px-3 py-4 text-sm text-muted-foreground">No notifications yet.</li>
            )}
          </ul>
          <div className="flex items-center justify-between border-t border-border px-3 py-2 text-xs font-semibold">
            {unread.length > 0 ? (
              <button
                type="button"
                className="text-primary"
                onClick={() => void markRead(null).then(() => q.refetch())}
              >
                Mark all as read
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              className="text-primary"
              onClick={() => {
                setOpen(false);
                setAll(true);
              }}
            >
              See all →
            </button>
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
      {all && (
        <AllNotifications
          onClose={() => setAll(false)}
          onOpen={(n) => {
            setAll(false);
            onOpen(n);
          }}
        />
      )}
    </>
  );
}

const KINDS: [string, string][] = [
  ["", "All"],
  ["ready_to_schedule", "New uploads"],
  ["scheduled", "Scheduled"],
  ["changes_requested", "Sent back"],
];

/** Every notification (up to 200), filterable by kind: for catching up after time away. */
function AllNotifications({
  onClose,
  onOpen,
}: {
  onClose: () => void;
  onOpen: (n: MkNotification) => void;
}) {
  const [kind, setKind] = useState("");
  const q = useQuery({
    queryKey: ["marketing", "notifications", "all"],
    staleTime: 15_000,
    queryFn: async () => {
      const r = await db
        .from("marketing_notifications")
        .select("id,kind,content_id,text,read_at,created_at")
        .order("created_at", { ascending: false })
        .limit(200);
      return (r.error ? [] : (r.data ?? [])) as MkNotification[];
    },
  });
  const items = (q.data ?? []).filter((n) => !kind || n.kind === kind);
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="cc-brand w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader className="text-left">
          <SheetTitle>Notifications</SheetTitle>
          <SheetDescription>The last 200, newest first. Click one to open it.</SheetDescription>
        </SheetHeader>
        <div className="flex flex-wrap gap-1.5 px-4" role="radiogroup" aria-label="Show">
          {KINDS.map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => setKind(k)}
              className={cn(
                "h-7 rounded-full border px-3 text-xs font-semibold",
                kind === k
                  ? "border-[var(--bb-blue)] bg-[var(--bb-blue)] text-white"
                  : "border-border hover:bg-accent",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <ul className="mt-3 divide-y divide-border px-4 pb-8">
          {q.isLoading && <li className="py-4 text-sm text-muted-foreground">Loading…</li>}
          {items.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                onClick={() => {
                  if (!n.read_at) void markRead([n.id]);
                  onOpen(n);
                }}
                className="flex w-full items-start gap-2 py-2.5 text-left text-sm hover:bg-accent/50"
              >
                <span
                  aria-hidden
                  className={cn(
                    "mt-1.5 size-2 shrink-0 rounded-full",
                    n.read_at ? "bg-transparent" : "bg-[var(--bb-aqua)]",
                  )}
                />
                <span className="min-w-0 flex-1">
                  <span className="block">{n.text}</span>
                  <span className="text-xs text-muted-foreground">{fmtTime(n.created_at)}</span>
                </span>
              </button>
            </li>
          ))}
          {!q.isLoading && !items.length && (
            <li className="py-4 text-sm text-muted-foreground">Nothing here.</li>
          )}
        </ul>
      </SheetContent>
    </Sheet>
  );
}
