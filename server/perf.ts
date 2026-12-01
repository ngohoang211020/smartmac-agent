export function shouldCompressContentType(contentType: string): boolean {
  const ct = String(contentType || '').toLowerCase();
  if (!ct) return false;
  if (ct.startsWith('text/')) return true;
  if (ct.includes('application/json')) return true;
  if (ct.includes('application/javascript') || ct.includes('text/javascript')) return true;
  if (ct.includes('image/svg+xml')) return true;
  if (ct.includes('+json') || ct.includes('+xml')) return true;
  return false;
}

export class TtlCache<T> {
  private store = new Map<string, { ts: number; data: T }>();
  private inFlight = new Map<string, Promise<T>>();

  constructor(private readonly defaultTtlMs: number, private readonly maxEntries = 50) {}

  getIfFresh(key: string, ttlMs = this.defaultTtlMs): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() - entry.ts <= ttlMs) {
      return entry.data;
    }
    return undefined;
  }

  async getOrLoad(
    key: string,
    loader: () => Promise<T>,
    options?: { ttlMs?: number; forceRefresh?: boolean }
  ): Promise<T> {
    const ttlMs = options?.ttlMs ?? this.defaultTtlMs;
    if (!options?.forceRefresh) {
      const fresh = this.getIfFresh(key, ttlMs);
      if (fresh !== undefined) return fresh;
    }

    const existingFlight = this.inFlight.get(key);
    if (existingFlight && !options?.forceRefresh) {
      return existingFlight;
    }

    let promise: Promise<T> | undefined;
    promise = (async () => {
      try {
        const data = await loader();
        this.set(key, data);
        return data;
      } finally {
        if (this.inFlight.get(key) === promise) {
          this.inFlight.delete(key);
        }
      }
    })();

    this.inFlight.set(key, promise);
    return promise;
  }

  set(key: string, data: T): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    }
    this.store.set(key, { ts: Date.now(), data });
    while (this.store.size > this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      this.store.delete(oldestKey);
    }
  }

  invalidate(key?: string): void {
    if (key === undefined) {
      this.store.clear();
      return;
    }
    this.store.delete(key);
  }
}
