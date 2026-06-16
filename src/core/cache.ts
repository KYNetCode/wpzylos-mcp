/**
 * WPZylos MCP — Analysis cache layer.
 *
 * Caches expensive file analysis results to avoid re-scanning
 * the framework on every tool call. Supports forced refresh.
 */

interface CacheEntry<T> {
  data: T;
  timestamp: number;
  ttlMs: number;
}

export class Cache {
  private store: Map<string, CacheEntry<unknown>> = new Map();

  /** Default TTL: 5 minutes. */
  private static readonly DEFAULT_TTL_MS = 5 * 60 * 1000;

  /**
   * Get a cached value, or compute it if missing/expired.
   */
  async get<T>(
    key: string,
    compute: () => Promise<T>,
    options?: { refresh?: boolean; ttlMs?: number }
  ): Promise<T> {
    const ttlMs = options?.ttlMs ?? Cache.DEFAULT_TTL_MS;

    if (!options?.refresh) {
      const entry = this.store.get(key) as CacheEntry<T> | undefined;
      if (entry && Date.now() - entry.timestamp < entry.ttlMs) {
        return entry.data;
      }
    }

    const data = await compute();
    this.store.set(key, { data, timestamp: Date.now(), ttlMs });
    return data;
  }

  /** Invalidate a specific key. */
  invalidate(key: string): void {
    this.store.delete(key);
  }

  /** Invalidate all keys matching a prefix. */
  invalidatePrefix(prefix: string): void {
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
      }
    }
  }

  /** Clear entire cache. */
  clear(): void {
    this.store.clear();
  }
}
