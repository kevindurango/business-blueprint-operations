// The database returns at most 1,000 rows per request, so a list that can grow past that (tasks, activity,
// calendar events) is read in pages until a page comes back short.
type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** `page(from, to)` reads rows from..to (inclusive), with a stable order (e.g. by id). */
export async function fetchAll<T>(
  page: (from: number, to: number) => Page<T>,
  size = 1000,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const out: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) return { data: out, error };
    out.push(...(data ?? []));
    if (!data || data.length < size) return { data: out, error: null };
  }
}
