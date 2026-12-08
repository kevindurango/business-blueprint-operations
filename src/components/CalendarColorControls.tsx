import { useState } from "react";
import { ChevronDown, ChevronUp, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CATEGORY_GROUPS, categoryById, groupOf } from "@/lib/events";
import type { CalendarColor } from "@/lib/calendar-colors";

export function ColorChip({ color, hidden, onToggle }: { color: CalendarColor; hidden: Set<string>; onToggle: (id: string) => void }) {
  const off = hidden.has(color.id);
  return <Button variant="outline" size="sm" aria-pressed={!off} title={color.label} onClick={() => onToggle(color.id)} className={`h-7 max-w-full gap-1.5 rounded-full px-2.5 text-[11px] ${off ? "text-muted-foreground line-through opacity-60" : "bg-surface"}`}>
    <span className={`team-legend-swatch shrink-0 ring-1 ring-border ${color.appearance ?? ""}`} style={color.color ? { backgroundColor: color.color } : undefined} aria-hidden="true" />
    <span className="truncate">{color.label}</span>
  </Button>;
}

export function AllColors({ colors, hidden, onToggle, onShowAll, onToggleGroup, onAddType, side = "top" }: {
  colors: CalendarColor[]; hidden: Set<string>; onToggle: (id: string) => void; onShowAll: () => void;
  onToggleGroup: (ids: string[]) => void; onAddType?: () => void;
  /** Which side of the button the list opens on. */
  side?: "top" | "bottom";
}) {
  const [search, setSearch] = useState("");
  const filtered = colors.filter((c) => c.label.toLowerCase().includes(search.toLowerCase())).sort((a, b) => a.label.localeCompare(b.label));
  const allOn = colors.every((c) => !hidden.has(c.id));
  return <Popover>
    <PopoverTrigger asChild><Button variant="outline" size="sm" className="h-7 rounded-full px-2.5 text-[11px]">All colors <span className="rounded-full bg-muted px-1.5 text-[10px]">{colors.length}</span>{side === "top" ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}</Button></PopoverTrigger>
    <PopoverContent side={side} align={side === "top" ? "end" : "start"} className="w-80 max-w-[calc(100vw-24px)] p-3" aria-label="Colors">
      <div className="mb-3 flex items-center justify-between"><h3 className="font-semibold">Colors</h3>{onAddType && <Button variant="ghost" size="sm" onClick={onAddType}><Plus className="size-3" />Add event type</Button>}</div>
      <div className="relative"><Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" /><Input aria-label="Search colors" placeholder="Search colors…" value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" /></div>
      <label className="my-3 flex items-center justify-between text-sm">Show all colors<Switch checked={allOn} onCheckedChange={(checked) => checked ? onShowAll() : onToggleGroup(colors.filter((c) => !hidden.has(c.id)).map((c) => c.id))} /></label>
      <div className="mb-2 flex flex-wrap gap-1">{CATEGORY_GROUPS.map((group) => {
        const ids = colors.filter((c) => { const category = categoryById[c.id]; return category && groupOf(category) === group.id; }).map((c) => c.id);
        if (!ids.length) return null;
        return <Button key={group.id} variant="ghost" size="sm" className="h-auto px-2 py-1 text-[11px]" aria-pressed={ids.some((id) => !hidden.has(id))} onClick={() => onToggleGroup(ids)}>{group.label}</Button>;
      })}</div>
      <div className="flex max-h-64 flex-col items-start gap-1 overflow-y-auto">{filtered.map((color) => <ColorChip key={color.id} color={color} hidden={hidden} onToggle={onToggle} />)}{!filtered.length && <p className="py-3 text-sm text-muted-foreground">No colors found.</p>}</div>
    </PopoverContent>
  </Popover>;
}