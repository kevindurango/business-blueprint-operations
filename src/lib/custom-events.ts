import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { fetchAll } from "@/lib/fetch-all";
import { categories, categoryOn, seriesIdOf, type CalendarEvent } from "@/lib/events";
import { AUDIENCES, isOnHold, showInOf, type Audience, type LeaveStatus, type TeamKind } from "@/lib/calendar-views";

/** The calendars saved with an event: the ones its type shows in. Only the names the database accepts are saved
 *  (Emerging Leaders isn't one; where an event shows is worked out from its type anyway). */
const STORED_CALENDARS = ["members", "aus", "nz"];
const storedShowIn = (e: CalendarEvent) => showInOf(e).filter((a) => STORED_CALENDARS.includes(a));

/** Event types offered in the add-event form — optionally filtered by category group. */
export const getEventTypes = (group?: string) =>
  categories
    .filter((c) => c.label.toLowerCase() !== "events" && !["teambirthday", "teamonleave", "teamtravel", "teamaway", "daletravel", "deantravel", "emailsendout"].includes(c.id) && !isOnHold(c.id) && (!group || (c.group ?? "live") === group))
    .map((c) => ({ value: c.label, category: c.id }));

export type EventTypeValue = string;

export const categoryForType = (type: string) =>
  categories.find((c) => c.label === type)?.id ?? categories[0].id;

export const DENIED_MESSAGE = "Access Denied: You do not have permission to modify events.";

type Row = {
  id: string;
  show_in: string[];
  team_kind: string | null;
  owner_id: string | null;
  person_name: string;
  leave_status: string | null;
  revision: number;
  series_id: string;
  title: string;
  date: string;
  end_date: string | null;
  time: string;
  location: string;
  category: string;
  day_categories: string[] | null;
  description: string;
  url: string | null;
  action_label: string | null;
  speaker: string | null;
  short: string | null;
  audience?: string | null;
};

const toEvent = (r: Row): CalendarEvent => ({
  id: r.id,
  showIn: r.show_in.filter((v): v is Audience => AUDIENCES.includes(v as Audience)),
  teamKind: r.team_kind ? r.team_kind as TeamKind : undefined,
  ownerId: r.owner_id ?? undefined,
  personName: r.person_name,
  leaveStatus: r.leave_status ? r.leave_status as LeaveStatus : undefined,
  revision: r.revision,
  seriesId: r.series_id,
  title: r.title,
  date: r.date,
  endDate: r.end_date ?? undefined,
  time: r.time,
  location: r.location,
  category: r.category,
  dayCategories: r.day_categories ?? undefined,
  description: r.description ?? "",
  url: r.url ?? undefined,
  actionLabel: r.action_label ?? undefined,
  speaker: r.speaker ?? undefined,
  short: r.short ?? undefined,
  audience: r.audience === "platinum" || r.audience === "all" ? r.audience : undefined,
});

const toRow = (e: CalendarEvent, userId?: string) => ({
  id: e.id,
  show_in: storedShowIn(e),
  series_id: seriesIdOf(e),
  title: e.title,
  date: e.date,
  end_date: e.endDate ?? null,
  time: e.time ?? "",
  location: e.location ?? "Team",
  category: e.category,
  day_categories: e.dayCategories ?? null,
  description: e.description ?? "",
  url: e.url ?? null,
  action_label: e.actionLabel ?? null,
  speaker: e.speaker ?? null,
  short: e.short ?? null,
  ...(e.audience ? { audience: e.audience } : {}),
  ...(userId ? { created_by: userId } : {}),
});

const addIsoDays = (iso: string, amount: number) => {
  const [year, month, day] = iso.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + amount));
  return value.toISOString().slice(0, 10);
};

/** Persist multi-day spans as linked daily rows, each retaining its own date. */
const toOccurrences = (event: CalendarEvent): CalendarEvent[] => {
  const seriesId = seriesIdOf(event);
  if (!event.endDate || event.endDate <= event.date) {
    return [{ ...event, seriesId, endDate: undefined, dayCategories: undefined }];
  }

  const occurrences: CalendarEvent[] = [];
  for (let date = event.date, index = 0; date <= event.endDate && index < 366; index += 1) {
    occurrences.push({
      ...event,
      id: `${event.id}--${date}`,
      seriesId,
      date,
      endDate: undefined,
      category: categoryOn(event, date),
      dayCategories: undefined,
    });
    date = addIsoDays(date, 1);
  }
  return occurrences;
};

const seriesUpdateRow = (event: CalendarEvent) => ({
  show_in: storedShowIn(event),
  title: event.title,
  time: event.time ?? "",
  location: event.location ?? "Team",
  category: event.category,
  description: event.description ?? "",
  url: event.url ?? null,
  action_label: event.actionLabel ?? null,
  speaker: event.speaker ?? null,
  short: event.short ?? null,
  ...(event.audience ? { audience: event.audience } : {}),
});

const EVENT_COLUMNS =
  "id,series_id,title,date,end_date,time,location,category,day_categories,description,url,action_label,speaker,short,show_in,team_kind,owner_id,person_name,leave_status,revision";

/** Read events, including the audience column when the database has it (it's added by a later migration,
 *  so an older database still loads without it). */
async function loadEventRows() {
  // In pages: the database returns at most 1,000 rows per request.
  const withAudience = await fetchAll((from, to) =>
    supabase.from("custom_events").select(`${EVENT_COLUMNS},audience`).order("id").range(from, to),
  );
  if (!withAudience.error) return withAudience;
  return fetchAll((from, to) =>
    supabase.from("custom_events").select(EVENT_COLUMNS).order("id").range(from, to),
  );
}

/**
 * Shared, cloud-backed team events plus the list of removed events.
 * Reads are public; every write is optimistic and reverts with an access-denied
 * toast when the signed-in user is not an authorised editor.
 */
export function useCustomEvents(canEdit: boolean, userId?: string) {
  const [customEvents, setCustomEvents] = useState<CalendarEvent[]>([]);
  const [deletedIds, setDeletedIds] = useState<Set<string>>(new Set());
  // "loading" until the saved events have arrived once, so lists don't say "Nothing scheduled" too early.
  const [loadState, setLoadState] = useState<"loading" | "loaded" | "failed">("loading");
  const refreshId = useRef(0);

  const refresh = useCallback(async () => {
    const requestId = ++refreshId.current;
    const [events, deletions] = await Promise.all([
      // Creator identity + audit columns are intentionally not readable publicly.
      loadEventRows(),
      supabase.rpc("get_removed_event_keys"),
    ]);
    if (requestId !== refreshId.current) return;
    if (events.error) throw new Error(events.error.message);
    if (events.data) setCustomEvents((events.data as Row[]).map(toEvent));
    setLoadState("loaded");
    if (deletions.data) setDeletedIds(new Set((deletions.data as string[])));
  }, []);

  useEffect(() => {
    setCustomEvents([]);
    setLoadState("loading");
    void refresh().catch(() => {
      setLoadState("failed");
      toast.error("Couldn't load the calendar's events. Check your connection and refresh the page.");
    });
    return () => { refreshId.current += 1; };
  }, [refresh, userId]);

  /** Guard every mutation: block non-editors up front, revert on a server refusal. */
  const guard = useCallback(
    async (optimistic: () => void, run: () => PromiseLike<{ error: unknown }>) => {
      if (!canEdit) {
        toast.error(DENIED_MESSAGE);
        return false;
      }
      optimistic();
      const { error } = await run();
      if (error) {
        toast.error(DENIED_MESSAGE);
        await refresh();
        return false;
      }
      return true;
    },
    [canEdit, refresh],
  );

  const addEvent = useCallback(
    async (event: CalendarEvent) => {
      const occurrences = toOccurrences(event);
      const userId = (await supabase.auth.getSession()).data.session?.user.id;
      return guard(
        () => {
          const ids = new Set(occurrences.map((occurrence) => occurrence.id));
          setCustomEvents((prev) => [
            ...prev.filter((existing) => !ids.has(existing.id)),
            ...occurrences,
          ]);
          setDeletedIds((prev) => {
            if (!prev.has(event.id)) return prev;
            const next = new Set(prev);
            next.delete(event.id);
            return next;
          });
        },
        async () => {
          await supabase.from("event_deletions").delete().eq("key", event.id);
           return supabase.from("custom_events").upsert(
             occurrences.map((occurrence) => toRow(occurrence, userId)),
           );
        },
      );
    },
    [guard],
  );

  const updateEvent = useCallback(
    async (event: CalendarEvent) => {
      await guard(
        () =>
          setCustomEvents((prev) =>
            prev.some((e) => e.id === event.id)
              ? prev.map((e) => (e.id === event.id ? event : e))
              : [...prev, event],
          ),
        () => supabase.from("custom_events").upsert(toRow(event)),
      );
    },
    [guard],
  );

  /** Update every row in a series while deliberately omitting all date fields. */
  const updateSeries = useCallback(
    async (seriesId: string, event: CalendarEvent) => {
      await guard(
        () =>
          setCustomEvents((prev) =>
            prev.map((existing) =>
              seriesIdOf(existing) === seriesId
                ? {
                    ...existing,
                    ...event,
                    id: existing.id,
                    seriesId,
                    date: existing.date,
                    endDate: undefined,
                    dayCategories: undefined,
                  }
                : existing,
            ),
          ),
        () =>
          supabase
            .from("custom_events")
            .update(seriesUpdateRow(event))
            .eq("series_id", seriesId),
      );
    },
    [guard],
  );

  const deleteEvent = useCallback(
    async (id: string) => {
      return guard(
        () => {
          setCustomEvents((prev) => prev.filter((e) => e.id !== id));
          setDeletedIds((prev) => new Set(prev).add(id));
        },
        async () => {
          await supabase.from("custom_events").delete().eq("id", id);
          return supabase.from("event_deletions").upsert({ key: id });
        },
      );
    },
    [guard],
  );

  const deleteSeries = useCallback(
    async (seriesId: string) => {
      return guard(
        () => setCustomEvents((prev) => prev.filter((event) => seriesIdOf(event) !== seriesId)),
        () => supabase.from("custom_events").delete().eq("series_id", seriesId),
      );
    },
    [guard],
  );

  /** Remove a single day of a multi-day event, leaving the rest of the series intact. */
  const deleteOccurrence = useCallback(
    async (id: string, date: string) => {
      const k = occurrenceKey(id, date);
      return guard(
        () => setDeletedIds((prev) => new Set(prev).add(k)),
        () => supabase.from("event_deletions").upsert({ key: k }),
      );
    },
    [guard],
  );

  /** Bring a previously deleted built-in event (or occurrence) back. */
  const restoreEvent = useCallback(
    async (id: string, date?: string) => {
      const keys = date ? [id, occurrenceKey(id, date)] : [id];
      await guard(
        () =>
          setDeletedIds((prev) => {
            const next = new Set(prev);
            keys.forEach((k) => next.delete(k));
            return next;
          }),
        () => supabase.from("event_deletions").delete().in("key", keys),
      );
    },
    [guard],
  );

  return {
    refresh,
    loadState,
    customEvents,
    deletedIds,
    addEvent,
    updateEvent,
    updateSeries,
    deleteEvent,
    deleteSeries,
    deleteOccurrence,
    restoreEvent,
  };
}

/** Stable per-day instance id for an event occurrence. */
export const occurrenceKey = (id: string, date: string) => `${id}@@${date}`;

/** True when the whole series or this specific day has been removed. */
export const isOccurrenceDeleted = (deleted: Set<string>, id: string, date: string) =>
  deleted.has(id) || deleted.has(occurrenceKey(id, date));

/** Team-created events can be edited or removed; built-in events are removed by ID. */
export const isCustomEvent = (id: string) => id.startsWith("custom-");

/** An event that covers more than one calendar day. */
export const isMultiDay = (e: { date: string; endDate?: string }) =>
  Boolean(e.endDate && e.endDate !== e.date);
