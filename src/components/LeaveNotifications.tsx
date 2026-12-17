import { useEffect, useState } from "react";
import { format, parseISO } from "date-fns";
import { Bell, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";

export function LeaveNotifications({ userId, version }: { userId?: string; version: number }) {
  const [items, setItems] = useState<Tables<"leave_notifications">[]>([]);
  useEffect(() => {
    let active = true;
    setItems([]);
    if (userId) void supabase.from("leave_notifications").select("*").eq("user_id", userId).is("dismissed_at", null).order("created_at", { ascending: false }).then(({ data, error }) => {
      if (active && data) setItems(data);
      if (error) toast.error("Could not load leave notifications. Please refresh.");
    });
    return () => { active = false; };
  }, [userId, version]);
  return <div className="grid gap-2" aria-live="polite">{items.map((item) => <div key={item.id} className="flex items-center gap-3 rounded-md border border-border bg-secondary px-4 py-3">
    <Bell className="size-4 shrink-0 text-primary" /><p className="flex-1 text-sm">Your leave for {format(parseISO(item.start_date), "d MMM")}{item.end_date !== item.start_date ? ` – ${format(parseISO(item.end_date), "d MMM")}` : ""} was {item.status}.{(item as { note?: string | null }).note ? <span className="mt-0.5 block text-muted-foreground">Reason: {(item as { note?: string | null }).note}</span> : null}</p>
    <Button variant="ghost" size="icon" aria-label="Dismiss notification" onClick={async () => {
      const { error } = await supabase.from("leave_notifications").update({ dismissed_at: new Date().toISOString() }).eq("id", item.id);
      if (error) return toast.error("Could not dismiss notification");
      setItems((prev) => prev.filter((i) => i.id !== item.id));
    }}><X className="size-4" /></Button>
  </div>)}</div>;
}