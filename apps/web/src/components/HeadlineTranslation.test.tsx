// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import HeadlineTranslation from "./HeadlineTranslation";
import { displayHeadline } from "../lib/headlineTranslation";
import type { HeadlineTranslationPresentation } from "../lib/api";

afterEach(cleanup);
const translated: HeadlineTranslationPresentation = {
  original_title: "דיווח חדש מירושלים", language_code: "he", display_language: "en",
  translated_title: "New report from Jerusalem", translation_status: "translated",
  original_summary: "מקור", summary_translation_status: "pending",
  translation: { target_language_code: "en", provider: "openrouter", summary_status: "not_requested" },
};

it("keeps translation provenance to a tag without adding reading blocks", () => {
  render(<HeadlineTranslation value={translated} showSummaryNotice showOriginal />);
  expect(screen.getByText("Translated").getAttribute("title")).toBe(translated.original_title);
  expect(screen.queryByText("Original headline")).toBeNull();
  expect(screen.queryByText("Source excerpt in original language")).toBeNull();
});

it("keeps pending source text readable with one original-language tag", () => {
  const value: HeadlineTranslationPresentation = { translation_status: "pending", translation_availability: {
    status: "quota_limited", reason: "The shared free provider allowance is exhausted.",
  } };
  render(<HeadlineTranslation value={value} />);
  expect(screen.getByText("Original")).toBeTruthy();
  expect(screen.queryByText(/allowance/)).toBeNull();
  expect(displayHeadline({ ...value, translated_title: "Unverified cache" }, "Original article")).toBe("Original article");
});

it("prefers valid cached text only for its requested display language", () => {
  expect(displayHeadline(translated, "Original article")).toBe("New report from Jerusalem");
  expect(displayHeadline({ ...translated, display_language: "fr" }, "Original article")).toBe("Original article");
  const { container } = render(<HeadlineTranslation value={{ translation_status: "not_required" }} />);
  expect(container.textContent).toBe("");
});
