// The database returns at most 1,000 rows per request, so a list that can grow past that (tasks, activity,
// calendar events) is read in pages until a page comes back short. Pages after the first are asked for a few at
// a time, side by side, instead of one after another.
type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** `page(from, to)` reads rows from..to (inclusive), with a stable order (e.g. by id). */
export async function fetchAll<T>(
  page: (from: number, to: number) => Page<T>,
  size = 1000,
  together = 4,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const first = await page(0, size - 1);
  if (first.error) return { data: [], error: first.error };
  const out: T[] = [...(first.data ?? [])];
  if (!first.data || first.data.length < size) return { data: out, error: null };
  for (let from = size; ; from += size * together) {
    const batch = await Promise.all(
      Array.from({ length: together }, (_, i) => page(from + i * size, from + (i + 1) * size - 1)),
    );
    for (const { data, error } of batch) {
      if (error) return { data: out, error };
      out.push(...(data ?? []));
      if (!data || data.length < size) return { data: out, error: null };
    }
  }
}
