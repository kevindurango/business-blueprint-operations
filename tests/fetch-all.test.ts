import { describe, expect, test } from "bun:test";
import { fetchAll } from "../src/lib/fetch-all";

const table = (n: number) => Array.from({ length: n }, (_, i) => i);
const pager =
  (rows: number[], calls: [number, number][], failFrom?: number) => (from: number, to: number) => {
    calls.push([from, to]);
    if (failFrom !== undefined && from >= failFrom)
      return Promise.resolve({ data: null, error: { message: "boom" } });
    return Promise.resolve({ data: rows.slice(from, to + 1), error: null });
  };

describe("fetchAll", () => {
  for (const n of [0, 5, 10, 11, 40, 41, 57, 100])
    test(`reads all ${n} rows in order`, async () => {
      const calls: [number, number][] = [];
      const r = await fetchAll(pager(table(n), calls), 10, 4);
      expect(r.error).toBeNull();
      expect(r.data).toEqual(table(n));
    });
  test("one request when everything fits on the first page", async () => {
    const calls: [number, number][] = [];
    await fetchAll(pager(table(7), calls), 10, 4);
    expect(calls.length).toBe(1);
  });
  test("later pages are asked for together", async () => {
    const calls: [number, number][] = [];
    await fetchAll(pager(table(25), calls), 10, 4);
    expect(calls.map((c) => c[0])).toEqual([0, 10, 20, 30, 40]);
  });
  test("an error stops and is reported", async () => {
    const calls: [number, number][] = [];
    const r = await fetchAll(pager(table(100), calls, 20), 10, 4);
    expect(r.error?.message).toBe("boom");
    expect(r.data).toEqual(table(20));
  });
});

describe("fetchAll with a key", () => {
  test("a second read asks for all the pages it had last time at once", async () => {
    const rows = table(23); // 3 pages of 10
    const first: [number, number][] = [];
    expect((await fetchAll(pager(rows, first), 10, 4, "t-key")).data).toEqual(rows);
    // Then it grows past what it had: still read completely, in order.
    const bigger = table(47);
    const second: [number, number][] = [];
    const starts: number[] = [];
    const r = await fetchAll(
      (from, to) => {
        starts.push(from);
        return pager(bigger, second)(from, to);
      },
      10,
      4,
      "t-key",
    );
    expect(r.data).toEqual(bigger);
    // First round: the 3 pages it had before, side by side.
    expect(starts.slice(0, 3)).toEqual([0, 10, 20]);
  });
});
