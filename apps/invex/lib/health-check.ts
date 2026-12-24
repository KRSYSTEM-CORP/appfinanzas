/** Coalesce concurrent checks and bound repeated database traffic to one check per window. */
export function createCachedHealthCheck(check: () => Promise<boolean>, ttlMs = 5_000, timeoutMs = 5_000): () => Promise<boolean> {
  let inFlight: Promise<boolean> | null = null;
  let cached: { value: boolean; until: number } | null = null;

  return async () => {
    if (cached && cached.until > Date.now()) return cached.value;
    if (!inFlight) {
      inFlight = Promise.resolve().then(check).catch(() => false);
      void inFlight.then((value) => {
        cached = { value, until: Date.now() + ttlMs };
        inFlight = null;
      });
    }
    // A timeout does not release the in-flight slot. A slow DB must not
    // trigger another batch of queries for each incoming health request.
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        inFlight,
        new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), timeoutMs); }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
}
