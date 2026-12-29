/** Every row of a read, 1,000 at a time (the API's limit). Throws if any part fails. */
export async function readAll<T>(
  what: string,
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>
): Promise<T[]> {
  let all: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error || !data) throw Object.assign(new Error(`${what}: ${error?.message ?? "no data"}`), { code: error?.code });
    all = all.concat(data as T[]);
    if ((data as T[]).length < 1000) return all;
  }
}

/** The table isn't there: its migration hasn't been applied. */
export function isMissingTable(e: unknown): boolean {
  const code = (e as { code?: string } | null)?.code;
  const message = e instanceof Error ? e.message : String((e as { message?: string } | null)?.message ?? "");
  return code === "42P01" || code === "PGRST205" || /could not find the table|relation .* does not exist/i.test(message);
}
