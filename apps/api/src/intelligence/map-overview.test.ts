import assert from "node:assert/strict";
import test from "node:test";
import { mapRegion, weeklySatelliteQuery } from "./map-overview";

test("regional coverage uses country continents and separates the Americas", () => {
  assert.equal(mapRegion("US", 40, -74), "North America");
  assert.equal(mapRegion("BR", -22, -43), "South America");
  assert.equal(mapRegion("NG", 6, 3), "Africa");
  assert.equal(mapRegion("DE", 52, 13), "Europe");
  assert.equal(mapRegion("JP", 35, 139), "Asia");
  assert.equal(mapRegion("AU", -33, 151), "Oceania");
});
test("weekly satellite captures are bounded by actual capture dates and retained image assets, independently of event activity", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  const statement = weeklySatelliteQuery(now);
  assert.match(statement.sql, /observation.captured_at BETWEEN.*interval '7 days'/);
  assert.match(statement.sql, /asset.expires_at>\$1/);
  assert.match(statement.sql, /observation.status='available'/);
  assert.match(statement.sql, /asset.asset_type='preview'/);
  assert.match(statement.sql, /LIMIT 200/);
  assert.doesNotMatch(statement.sql, /last_activity_time|event.status/);
  assert.deepEqual(statement.params, [now]);
});
