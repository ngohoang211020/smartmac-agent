export function shouldCompressContentType(contentType) {
    const ct = String(contentType || '').toLowerCase();
    if (!ct)
        return false;
    if (ct.startsWith('text/'))
        return true;
    if (ct.includes('application/json'))
        return true;
    if (ct.includes('application/javascript') || ct.includes('text/javascript'))
        return true;
    if (ct.includes('image/svg+xml'))
        return true;
    if (ct.includes('+json') || ct.includes('+xml'))
        return true;
    return false;
}
export class TtlCache {
    defaultTtlMs;
    maxEntries;
    store = new Map();
    inFlight = new Map();
    constructor(defaultTtlMs, maxEntries = 50) {
        this.defaultTtlMs = defaultTtlMs;
        this.maxEntries = maxEntries;
    }
    getIfFresh(key, ttlMs = this.defaultTtlMs) {
        const entry = this.store.get(key);
        if (!entry)
            return undefined;
        if (Date.now() - entry.ts <= ttlMs) {
            return entry.data;
        }
        return undefined;
    }
    async getOrLoad(key, loader, options) {
        const ttlMs = options?.ttlMs ?? this.defaultTtlMs;
        if (!options?.forceRefresh) {
            const fresh = this.getIfFresh(key, ttlMs);
            if (fresh !== undefined)
                return fresh;
        }
        const existingFlight = this.inFlight.get(key);
        if (existingFlight && !options?.forceRefresh) {
            return existingFlight;
        }
        let promise;
        promise = (async () => {
            try {
                const data = await loader();
                this.set(key, data);
                return data;
            }
            finally {
                if (this.inFlight.get(key) === promise) {
                    this.inFlight.delete(key);
                }
            }
        })();
        this.inFlight.set(key, promise);
        return promise;
    }
    set(key, data) {
        if (this.store.has(key)) {
            this.store.delete(key);
        }
        this.store.set(key, { ts: Date.now(), data });
        while (this.store.size > this.maxEntries) {
            const oldestKey = this.store.keys().next().value;
            if (oldestKey === undefined)
                break;
            this.store.delete(oldestKey);
        }
    }
    invalidate(key) {
        if (key === undefined) {
            this.store.clear();
            return;
        }
        this.store.delete(key);
    }
}
