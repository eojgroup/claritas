import { expect, it } from "vitest";
import { developmentSources } from "./developmentSources";
import type { IntelligenceOverview } from "./api";
const entry = { source_refs: [] } as unknown as IntelligenceOverview["timeline"][number];

it("keeps publisher names separate from article headlines and includes observations without URLs", () => {
  expect(developmentSources({ ...entry, source_refs: [
    { label: "Central bank changes rates", source_name: "European Central Bank", domain: "news", url: "https://ecb.europa.eu/report" },
    { label: "Earthquake observation", source_name: "USGS", domain: "earth_observation", url: null },
  ] })).toEqual([
    { label: "European Central Bank", url: "https://ecb.europa.eu/report" }, { label: "USGS", url: null },
  ]);
});
it("shows Bluesky and account identity once, with safe legacy fallbacks", () => {
  expect(developmentSources({ ...entry, posting_accounts: [{ platform: "bluesky", account_id: "author", display_name: "Reuters", handle: "@reuters.com", url: "https://bsky.app/profile/reuters.com/post/1" }],
    source_refs: [{ label: "Reuters", domain: "social", url: null }],
  })).toEqual([{ label: "Bluesky · Reuters (@reuters.com)", url: "https://bsky.app/profile/reuters.com/post/1" }]);
  expect(developmentSources(entry)).toEqual([{ label: "Source not recorded", url: null }]);
  expect(developmentSources({ ...entry, source_refs: [{ label: "Headline", domain: "news", url: "javascript:alert(1)", source_name: "Publisher" }] })).toEqual([{ label: "Publisher", url: null }]);
});
