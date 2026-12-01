import assert from "node:assert/strict";
import test from "node:test";
import { isEditorialReporting } from "./editorial-quality";

export const editorialCases: Array<[string,string,boolean]> = [
  ["Prediksi Pohang Steelers vs Shanghai Port di ACL Elite 2026/2027: Tim Tamu Menang 1 Gol", "", false],
  ["Link Trực Tiếp Pohang Steelers vs Shanghai Port vào lúc 17:00 01/12/2026 - CakhiaTV", "", false],
  ["Vita ya 16 bora Uganda kazi ipo kwa Ufaransa", "", false],
  ["12 O'Clock High: Bombing the Reich (PC) – Paperikenraali", "", false],
  ["U.S. crude oil posts biggest monthly loss since March 2020", "", true],
  ["FAA leader to face Congress after nationwide ground stop", "", true],
  ["Football stadium evacuated after an explosion", "", true],
  ["Football match preview: Team A vs Team B", "Police report injuries and an attack at the venue.", true],
  ["Port of Shanghai reports record cargo volumes", "", true],
  ["Central bank holds rates", "", true],
  ["Government announces Planning Commission (PC) appointments", "", true],
  ["SiriusXM Holdings Inc. - Common Stock (Nasdaq:SIRI) Stock Quote", "", false],
  ["Tesla stock price today surges after earnings results", "", true],
];
test("curated reporting separates sports listings and reviews from actual material events", () => {
  for (const [title,summary,eligible] of editorialCases) assert.equal(isEditorialReporting(title,summary),eligible,title);
});
