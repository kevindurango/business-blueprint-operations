import { describe, expect, test } from "bun:test";
import { eventProjectName, eventProjectRename, isEventProjectName } from "../src/lib/cc/events";

describe("event project names follow the event's dates", () => {
  const ev = { key: "deepdive-2027-01-13", title: "Deep Dive", start: "2027-01-20", end: null };

  test("names a single event by its title and date", () => {
    expect(eventProjectName(ev)).toBe("Deep Dive · Wed, 20 Jan 2027");
    expect(
      eventProjectName({ title: "Conference In-Person", start: "2027-02-01", end: "2027-02-04" }),
    ).toBe("Conference In-Person · Mon, 1 Feb – Thu, 4 Feb 2027");
  });

  test("recognises automatic names only", () => {
    expect(isEventProjectName("Deep Dive · Wed, 13 Jan 2027")).toBe(true);
    expect(isEventProjectName("Conference In-Person · Mon, 1 Feb – Thu, 4 Feb 2027")).toBe(true);
    expect(isEventProjectName("Deep Dive (January, with Dale)")).toBe(false);
    expect(isEventProjectName("A-Teams · January 2027")).toBe(false);
  });

  test("a moved event's project gets the new date", () => {
    const pr = { id: "wf-deepdive-2027-01-13", name: "Deep Dive · Wed, 13 Jan 2027" };
    expect(eventProjectRename(pr, ev)).toBe("Deep Dive · Wed, 20 Jan 2027");
  });

  test("leaves up-to-date, hand-typed and monthly names alone", () => {
    expect(
      eventProjectRename(
        { id: "wf-deepdive-2027-01-13", name: "Deep Dive · Wed, 20 Jan 2027" },
        ev,
      ),
    ).toBeNull();
    expect(
      eventProjectRename({ id: "wf-deepdive-2027-01-13", name: "Deep Dive with Dale" }, ev),
    ).toBeNull();
    expect(
      eventProjectRename(
        { id: "wf-ateam-month-2027-01", name: "AUS A-Team · Mon, 4 Jan 2027" },
        {
          ...ev,
          key: "cal2027-ateam-aus-mon-2027-01-04",
        },
      ),
    ).toBeNull();
  });
});
