// Supplemental per-instance protection. Firebase and GoTrue still apply their
// own limits. Never trust a caller-provided IP on a non-Vercel host.
export function attemptBudget(maximum: number) {
  const hits = new Map<string, number>();
  let reset = 0;
  return (key: string, time = Date.now()) => {
    if (time >= reset) {
      hits.clear();
      reset = time + 60_000;
    }
    if (hits.size >= 4096 && !hits.has(key)) return false;
    const count = (hits.get(key) ?? 0) + 1;
    hits.set(key, count);
    return count <= maximum;
  };
}
