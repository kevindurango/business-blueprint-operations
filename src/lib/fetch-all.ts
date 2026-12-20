// The database returns at most 1,000 rows per request, so a list that can grow past that (tasks, activity,
// calendar events) is read in pages until a page comes back short. Pages after the first are asked for a few at
// a time, side by side, instead of one after another.
type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** How many pages each list had last time it was read (by `key`), so the next read asks for them all at once. */
const lastPages = new Map<string, number>();

/** `page(from, to)` reads rows from..to (inclusive), with a stable order (e.g. by id). With a `key` (e.g. the
 *  table's name), a list read before is fetched in one round: all the pages it had last time, side by side. */
export async function fetchAll<T>(
  page: (from: number, to: number) => Page<T>,
  size = 1000,
  together = 4,
  key?: string,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const out: T[] = [];
  const done = () => {
    if (key) lastPages.set(key, Math.floor(out.length / size) + 1);
    return { data: out, error: null };
  };
  // First round: the pages it had last time (one page the first time).
  let n = Math.max(1, key ? (lastPages.get(key) ?? 1) : 1);
  for (let from = 0; ;) {
    const batch = await Promise.all(
      Array.from({ length: n }, (_, i) => page(from + i * size, from + (i + 1) * size - 1)),
    );
    for (const { data, error } of batch) {
      if (error) return { data: out, error };
      out.push(...(data ?? []));
      if (!data || data.length < size) return done();
    }
    from += n * size;
    n = together;
  }
}
