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
