import { describe, expect, test } from "bun:test";
import { checkinLines, checkinTitle } from "../src/lib/cc/checkin";

describe("check-in lines", () => {
  test("drops dates from titles", () => {
    expect(
      checkinTitle("Update the TeamBrain database with this session's details · Wed, 2 Dec"),
    ).toBe("Update the TeamBrain database with this session's details");
    expect(checkinTitle("Set up the A-Team event in Ontraport · Mon, 4 Jan")).toBe(
      "Set up the A-Team event in Ontraport",
    );
    expect(checkinTitle("Send the report by 2026-12-14")).toBe("Send the report");
    expect(checkinTitle("Book venue – Thu, 18 Feb 2027")).toBe("Book venue");
    expect(checkinTitle("Plain task")).toBe("Plain task");
  });
  test("groups similar tasks into one line", () => {
    expect(
      checkinLines([
        "Update the TeamBrain database with this session's details · Wed, 2 Dec",
        "Update the TeamBrain database with this session's details · Wed, 16 Dec",
        "Social media post: 1 of 4",
        "Social media post: 2 of 4",
        "Social post: 1 week",
        "Call Lyn",
      ]),
    ).toBe(
      [
        "- Update the TeamBrain database with this session's details",
        "- Social media post",
        "- Social post: 1 week",
        "- Call Lyn",
      ].join("\n"),
    );
  });
  test("keeps a title that is only a date", () => {
    expect(checkinLines(["2 Dec"])).toBe("- 2 Dec");
  });
});
