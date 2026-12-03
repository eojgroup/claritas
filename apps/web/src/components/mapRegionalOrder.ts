export function mapRegionalOrder<T extends { id: string; mapRegion?: string; priority?: number; selected?: boolean }>(points: T[]): T[] {
  const sorted = [...points].sort((a, b) => Number(Boolean(b.selected)) - Number(Boolean(a.selected)) || (b.priority ?? 0) - (a.priority ?? 0));
  const seen = new Set<string>();
  const leaders = sorted.filter(point => {
    const region = point.mapRegion || "Other";
    if (seen.has(region)) return false;
    seen.add(region); return true;
  });
  const ids = new Set(leaders.map(point => point.id));
  return [...leaders, ...sorted.filter(point => !ids.has(point.id))];
}
