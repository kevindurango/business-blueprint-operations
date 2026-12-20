import { expect, test } from "bun:test";
import { addDays, dayDiff, fmtDate, fmtDateYear, fmtTime } from "../src/lib/cc/dates";

test("date helpers (fast versions) give the same text as before", () => {
  expect(fmtDate("2027-02-01")).toBe("Mon, 1 Feb");
  expect(fmtDate("2027-02-01")).toBe("Mon, 1 Feb"); // second time from the cache
  expect(fmtDateYear("2027-12-31")).toBe("Fri, 31 Dec 2027");
  expect(fmtTime("2027-03-31T22:30:00Z")).toBe("1 Apr, 6:30 am"); // Manila time
  expect(addDays("2027-02-27", 2)).toBe("2027-03-01");
  expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  expect(dayDiff("2027-01-10", "2027-01-01")).toBe(9);
  expect(fmtDate(null)).toBe("");
});
