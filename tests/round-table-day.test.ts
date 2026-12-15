import { describe, expect, test } from "bun:test";
import {
  proposal,
  typeOfEvent,
  type CalEvent,
  type EventRef,
  type EventSettings,
} from "../src/lib/cc/events";

// The Round Table Day is part of each in-person Conference: its steps are in the Conference workflow.
const conf = (start: string, end: string): CalEvent => ({
  key: `conf-${start}`,
  title: "Conference In-Person",
  start,
  end,
  category: "masterclass",
  dayCategories: ["masterclass", "blueprint", "blueprint", "roundtable"],
  location: "",
  source: "Calendar",
});
const settings: EventSettings = { tiers: {}, eventTypes: {} };
const ref = {
  SRC: {},
  TIERS: {},
  COMPS: {},
  CAL_EVENTS: [],
  ETYPES: [{ id: "conf", label: "Conference (in-person)", tier: "big", wf: "conf" }],
  WF: {
    conf: {
      label: "Conference (in-person)",
      type: "conf",
      stages: [
        {
          name: "Round Table Day: confirm mentors",
          steps: [
            { id: "RT02", t: "Confirmation email", txt: "", when: { k: "before", d: 25 } },
            { id: "RT04", t: "Mentor Dinner", txt: "", when: { k: "before", d: 39 }, months: [11] },
          ],
        },
        {
          name: "Round Table Day: wrap up",
          steps: [{ id: "RT12", t: "Mentor records", txt: "", when: { k: "after", d: 7 } }],
        },
      ],
    },
  },
} as unknown as EventRef;
const tasks = (start: string, end: string) => {
  const ev = conf(start, end);
  return proposal(ref, settings, [ev], ev)!.stages.flatMap((s) => s.tasks);
};

describe("Round Table Day steps in the Conference workflow", () => {
  test("the conference is one project with the Round Table Day steps", () => {
    expect(typeOfEvent(conf("2027-02-01", "2027-02-04"), settings)).toBe("conf");
    expect(tasks("2027-02-01", "2027-02-04").map((t) => t.key)).toEqual(["RT02", "RT12"]);
  });

  test("timed from the conference: 4 weeks before the Thursday, and a week after it", () => {
    const [email, wrap] = tasks("2027-02-01", "2027-02-04");
    expect(email.due).toBe("2027-01-07"); // 25 days before Mon 1 Feb = 28 days before Thu 4 Feb
    expect(wrap.due).toBe("2027-02-11"); // a week after the conference's last day
  });

  test("the Mentor Dinner is only for the November conference", () => {
    expect(tasks("2027-11-08", "2027-11-11").map((t) => t.key)).toEqual(["RT02", "RT04", "RT12"]);
  });
});
