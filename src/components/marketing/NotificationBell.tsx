// The bell in the Command Centre header: Marketing notifications (new uploads for schedulers, scheduled or sent
// back for the uploader). Kept apart from the Marketing screens so the header doesn't load them.
import { useState } from "react";
import { Bell } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { fmtTime } from "@/lib/cc/dates";
import {
  markRead,
  useMarketingLive,
  useNotifications,
  type MkNotification,
} from "@/lib/marketing/data";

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
  if (!enabled) return null;
  const items = q.data ?? [];
  const unread = items.filter((n) => !n.read_at);
  return (
    <DropdownMenu
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o && unread.length) void markRead(unread.map((n) => n.id)).then(() => q.refetch());
      }}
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
        <div className="border-b border-border px-3 py-2 text-sm font-semibold">Notifications</div>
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
        {unread.length > 1 && (
          <button
            type="button"
            className="w-full border-t border-border px-3 py-2 text-left text-xs font-semibold text-primary"
            onClick={() => void markRead(null).then(() => q.refetch())}
          >
            Mark all as read
          </button>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
