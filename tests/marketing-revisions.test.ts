import { describe, expect, test } from "bun:test";
import { canRevise, fmtDuration, revisionsFor } from "../src/lib/marketing/video";
import type { MkContent, MkData } from "../src/lib/marketing/data";

const RYLY = "ryly";
const JEFF = "jeff";
const video = (p: Partial<MkContent>) =>
  ({
    id: Math.random().toString(36).slice(2),
    status: "revisions_required",
    uploaded_by: RYLY,
    assignee_id: RYLY,
    change_due: null,
    ...p,
  }) as MkContent;
const data = (level: MkData["level"], me: string | null, content: MkContent[]) =>
  ({ level, me, content }) as unknown as MkData;

describe("Videos sent back for changes", () => {
  const mine = video({ change_due: "2027-01-10" });
  const toJeff = video({ assignee_id: JEFF, change_due: "2027-01-05" });
  const planned = video({ uploaded_by: null }); // review-workflow revisions, not an uploaded video
  const queued = video({ status: "ready_to_schedule" });
  const all = [mine, toJeff, planned, queued];

  test("editors see only theirs; schedulers and managers see every one, soonest due first", () => {
    // Ryly uploaded both, so he sees both (one was sent to Jeffrey).
    expect(revisionsFor(data("editor", RYLY, all))).toEqual([toJeff, mine]);
    expect(revisionsFor(data("editor", "someone", all))).toEqual([]);
    expect(revisionsFor(data("editor", JEFF, all))).toEqual([toJeff]);
    expect(revisionsFor(data("scheduler", "wayne", all))).toEqual([toJeff, mine]);
    expect(revisionsFor(data("manager", "boss", all))).toEqual([toJeff, mine]);
  });
  test("an editor who uploaded it can still answer it if it went to someone else", () => {
    expect(revisionsFor(data("editor", RYLY, [toJeff]))).toEqual([toJeff]);
  });
  test("who can upload the next version", () => {
    expect(canRevise(data("editor", JEFF, []), toJeff)).toBe(true);
    expect(canRevise(data("editor", JEFF, []), mine)).toBe(false);
    expect(canRevise(data("scheduler", "wayne", []), mine)).toBe(false);
    expect(canRevise(data("approver", "jerson", []), mine)).toBe(false);
    expect(canRevise(data("manager", "boss", []), mine)).toBe(true);
    expect(canRevise(data("editor", null, []), mine)).toBe(false);
  });
});

describe("Video length", () => {
  test("formats seconds", () => {
    expect(fmtDuration(15)).toBe("0:15");
    expect(fmtDuration(252)).toBe("4:12");
    expect(fmtDuration(3725)).toBe("1:02:05");
    expect(fmtDuration(null)).toBe("");
  });
});
