export function getOrCreate<T>(items: Map<string, T>, key: string, create: () => T): T {
  const existing = items.get(key);
  if (existing) return existing;
  const created = create();
  items.set(key, created);
  return created;
}
