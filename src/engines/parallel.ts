/**
 * Runs `work` on a few items at once. Large items wait until the ones in progress leave room for
 * them. After a failure nothing new starts, and the error is passed on once the rest has ended.
 */
export async function inParallel<T>(
  items: readonly T[],
  {
    limit,
    capacity = Infinity,
    weight = () => 0,
  }: { limit: number; capacity?: number; weight?: (item: T) => number },
  work: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0,
    running = 0,
    used = 0;
  let failure: { error: unknown } | undefined;
  await new Promise<void>((resolve) => {
    const pump = () => {
      while (!failure && next < items.length && running < limit) {
        const item = items[next]!,
          size = weight(item);
        if (running && used + size > capacity) break;
        next++;
        running++;
        used += size;
        work(item)
          .catch((error: unknown) => {
            failure ??= { error };
          })
          .then(() => {
            running--;
            used -= size;
            pump();
          });
      }
      if (!running && (failure || next === items.length)) resolve();
    };
    pump();
  });
  if (failure) throw (failure as { error: unknown }).error;
}
