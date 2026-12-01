/** Coalesce discovery, but never retain a rejected request after a rollout. */
export function cachedAuthDiscovery<T>(cache: Map<string, Promise<T>>, key: string, discover: () => Promise<T>): Promise<T> {
  const cached = cache.get(key);
  if (cached) return cached;
  const pending = Promise.resolve().then(discover);
  cache.set(key, pending);
  void pending.catch(() => { if (cache.get(key) === pending) cache.delete(key); });
  return pending;
}
