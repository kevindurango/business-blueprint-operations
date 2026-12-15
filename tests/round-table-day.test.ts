import { describe, expect, test } from "bun:test";
import {
  proposal,
  roundTableDays,
  typeOfEvent,
  type CalEvent,
  type EventRef,
  type EventSettings,
} from "../src/lib/cc/events";

const conf = (key: string, start: string, end: string): CalEvent => ({
  key,
  title: "Conference In-Person",
  start,
  end,
  category: "masterclass",
  dayCategories: ["masterclass", "blueprint", "blueprint", "roundtable"],
  location: "",
  source: "Calendar",
});
const settings: EventSettings = { tiers: {}, eventTypes: {} };

describe("Round Table Day: its own event on the conference's Thursday", () => {
  test("one per in-person conference, on its Round Table day", () => {
    const [rtd] = roundTableDays([conf("cal2027-conf-feb", "2027-02-01", "2027-02-04")]);
    expect(rtd.key).toBe("cal2027-conf-feb-rtd");
    expect(rtd.start).toBe("2027-02-04");
    expect(rtd.category).toBe("roundtable");
    expect(typeOfEvent(rtd, settings)).toBe("rtd");
  });

  test("moves with the conference", () => {
    const [rtd] = roundTableDays([conf("cal2027-conf-feb", "2027-02-08", "2027-02-11")]);
    expect(rtd.key).toBe("cal2027-conf-feb-rtd");
    expect(rtd.start).toBe("2027-02-11");
  });

  test("none for single-day events, or when the calendar has its own Round Table Day that date", () => {
    expect(roundTableDays([{ ...conf("x", "2027-02-01", "2027-02-01"), end: null }])).toEqual([]);
    const own: CalEvent = {
      ...conf("own-rtd", "2027-02-04", "2027-02-04"),
      end: null,
      category: "roundtable",
      dayCategories: null,
    };
    expect(roundTableDays([conf("c", "2027-02-01", "2027-02-04"), own])).toEqual([]);
  });
});

describe("a step can be only for events in some months", () => {
  const ref = {
    SRC: {},
    TIERS: {},
    COMPS: {},
    CAL_EVENTS: [],
    ETYPES: [{ id: "rtd", label: "Round Table Day", tier: "plat", wf: "rtd" }],
    WF: {
      rtd: {
        label: "Round Table Day",
        type: "rtd",
        stages: [
          {
            name: "Before",
            steps: [
              { id: "RT02", t: "Confirmation email", txt: "", when: { k: "before", d: 28 } },
              {
                id: "RT04",
                t: "Mentor Dinner",
                txt: "",
                when: { k: "before", d: 42 },
                months: [11],
              },
            ],
          },
        ],
      },
    },
  } as unknown as EventRef;
  const keys = (start: string, end: string) => {
    const [rtd] = roundTableDays([conf("c", start, end)]);
    return proposal(ref, settings, [rtd], rtd)!.stages.flatMap((s) => s.tasks.map((t) => t.key));
  };

  test("the Mentor Dinner is only for the November Round Table Day", () => {
    expect(keys("2027-02-01", "2027-02-04")).toEqual(["RT02"]);
    expect(keys("2027-11-08", "2027-11-11")).toEqual(["RT02", "RT04"]);
  });
});
