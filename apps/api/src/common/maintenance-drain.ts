// Keep the drain inside the existing HTTP handling budget. Any outstanding
// database statement remains bounded by the physical connection deadlines.
export async function drainMaintenance(
  work: readonly (Promise<void> | undefined)[],
  deadlineMs: number,
): Promise<boolean> {
  if (!work.some((operation) => operation !== undefined)) return true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.allSettled(work).then(() => true),
      new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), deadlineMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
