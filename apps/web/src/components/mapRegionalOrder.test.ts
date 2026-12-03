import { expect, it } from "vitest";
import { mapRegionalOrder } from "./mapRegionalOrder";

it("keeps the highest-priority event from each continent ahead of a busy region's repeats", () => {
  const result = mapRegionalOrder([
    { id: "asia-low", mapRegion: "Asia", priority: .3 },
    { id: "asia-high", mapRegion: "Asia", priority: .9 },
    { id: "asia-repeat", mapRegion: "Asia", priority: .8 },
    { id: "africa", mapRegion: "Africa", priority: .4 },
    { id: "europe", mapRegion: "Europe", priority: .5 },
  ]);
  expect(result.slice(0, 3).map(p => p.id)).toEqual(["asia-high", "europe", "africa"]);
  expect(result).toHaveLength(5);
});
it("retains selected events and does not mutate the source array", () => {
  const points = [{ id: "first", mapRegion: "Europe", priority: 1 }, { id: "selected", mapRegion: "Europe", priority: 0, selected: true }];
  expect(mapRegionalOrder(points)[0].id).toBe("selected");
  expect(points[0].id).toBe("first");
});
