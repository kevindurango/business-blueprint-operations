import { expect, test } from "bun:test";
import { sortLegend } from "../src/lib/legend-order";

const ids = (list: string[]) => sortLegend(list.map((id) => ({ id }))).map((x) => x.id);

test("big events first, small/admin items last, unknown types in between", () => {
  expect(
    ids([
      "holiday",
      "ateam",
      "funwithai",
      "custom-new-thing",
      "deepdive",
      "conference",
      "blueprint",
      "workweek",
    ]),
  ).toEqual([
    "blueprint",
    "conference",
    "deepdive",
    "funwithai",
    "custom-new-thing",
    "ateam",
    "workweek",
    "holiday",
  ]);
});

test("Team calendar keys", () => {
  expect(ids(["team-email", "team-birthday", "team-approved", "team-closed"])).toEqual([
    "team-closed",
    "team-approved",
    "team-birthday",
    "team-email",
  ]);
});
