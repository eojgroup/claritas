// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import SocialSubscriptionsPanel from "./SocialSubscriptionsPanel";
import { fetchSocialSubscriptions, saveSocialSubscriptions, type SocialSubscriptions } from "../lib/socialApi";
vi.mock("../lib/socialApi", () => ({ fetchSocialSubscriptions: vi.fn(), saveSocialSubscriptions: vi.fn() }));
const subscriptions: SocialSubscriptions = { accounts: [
  { account_id: "did:plc:reuters", platform: "bluesky", display_name: "Reuters", handle: "reuters.com", profile_url: "https://bsky.app/profile/reuters.com", subscribed: true },
  { account_id: "did:plc:bloomberg", platform: "bluesky", display_name: "Bloomberg", handle: "bloomberg.com", profile_url: "https://bsky.app/profile/bloomberg.com", subscribed: false },
] };
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchSocialSubscriptions).mockResolvedValue(structuredClone(subscriptions));
});
afterEach(cleanup);

it("persists an explicit empty account selection and reports save failures without discarding the draft", async () => {
  vi.mocked(saveSocialSubscriptions).mockRejectedValueOnce(new Error("Save unavailable"))
    .mockResolvedValueOnce({ accounts: subscriptions.accounts.map(a => ({ ...a, subscribed: false })) });
  render(<SocialSubscriptionsPanel />);
  const reuters = await screen.findByRole("checkbox", { name: /Reuters/ });
  fireEvent.click(reuters);
  fireEvent.click(screen.getByRole("button", { name: "Save subscriptions" }));
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Save unavailable ");
  expect((reuters as HTMLInputElement).checked).toBe(false);
  await waitFor(() => expect((screen.getByRole("button", { name: "Save subscriptions" }) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "Save subscriptions" }));
  expect(await screen.findByText("Subscriptions saved")).toBeTruthy();
  expect(saveSocialSubscriptions).toHaveBeenLastCalledWith([]);
});
