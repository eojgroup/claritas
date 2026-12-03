// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import BlueskyFeed, { SocialSubscriptionsPanel } from "./BlueskyFeed";
import { fetchSocialSignals, fetchSocialSubscriptions, saveSocialSubscriptions, type SocialSignal, type SocialSubscriptions } from "../lib/socialApi";

vi.mock("../lib/socialApi", () => ({ fetchSocialSignals: vi.fn(), fetchSocialSubscriptions: vi.fn(), saveSocialSubscriptions: vi.fn() }));
const subscriptions: SocialSubscriptions = { accounts: [
  { account_id: "did:plc:reuters", platform: "bluesky", display_name: "Reuters", handle: "reuters.com", profile_url: "https://bsky.app/profile/reuters.com", subscribed: true },
  { account_id: "did:plc:bloomberg", platform: "bluesky", display_name: "Bloomberg", handle: "bloomberg.com", profile_url: "https://bsky.app/profile/bloomberg.com", subscribed: false },
] };
const post = { id: 1, text: "Port activity reported", posted_at: "2026-12-03T08:00:00Z", url: "https://bsky.app/profile/reuters.com/post/1",
  posted_by: { display_name: "Reuters", handle: "reuters.com", account_id: "did:plc:reuters" }, responsible_party: { name: "Reuters" },
  images: [{ preview_url: "/api/proxy-image?url=https%3A%2F%2Fcdn.bsky.app%2Fphoto", alt_text: "Vessels at port" }],
} as SocialSignal;
const response = (items: SocialSignal[]) => ({ items, count: items.length, page: { total: items.length, limit: 3, offset: 0 } });
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchSocialSubscriptions).mockResolvedValue(structuredClone(subscriptions));
  vi.mocked(fetchSocialSignals).mockResolvedValue(response([post]));
});
afterEach(cleanup);

it("shows the publishing account, handle, image and original post in the scoped Following feed", async () => {
  const open = vi.fn();
  render(<BlueskyFeed country="SE" hours={72} query="port" compact onOpen={open} />);
  expect(await screen.findByRole("heading", { name: "Reuters" })).toBeTruthy();
  expect(screen.getByText("@reuters.com")).toBeTruthy();
  expect(screen.getByRole("img", { name: "Vessels at port" }).getAttribute("src")).toBe(post.images![0].preview_url);
  expect(screen.getByRole("link", { name: "Open post" }).getAttribute("href")).toBe(post.url);
  expect(fetchSocialSignals).toHaveBeenCalledWith(expect.objectContaining({ country: "SE", hours: 72, q: "port", following: true, limit: 3 }), expect.any(AbortSignal));
  fireEvent.click(screen.getByRole("button", { name: "More on Bluesky" }));
  expect(open).toHaveBeenCalledOnce();
});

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

it("refreshes the feed after subscriptions are saved and gives an actionable empty state", async () => {
  vi.mocked(saveSocialSubscriptions).mockResolvedValue({ accounts: subscriptions.accounts.map(a => ({ ...a, subscribed: false })) });
  render(<BlueskyFeed country={null} hours={24} />);
  await screen.findByText("Port activity reported");
  fireEvent.click(screen.getByRole("button", { name: "Choose Bluesky accounts" }));
  fireEvent.click(await screen.findByRole("checkbox", { name: /Reuters/ }));
  vi.mocked(fetchSocialSignals).mockResolvedValue(response([]));
  fireEvent.click(screen.getByRole("button", { name: "Save subscriptions" }));
  await screen.findByText("Subscriptions saved");
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(await screen.findByText(/No posts from your subscribed accounts/)).toBeTruthy();
  expect(fetchSocialSignals).toHaveBeenCalledTimes(2);
});

it("ignores a late response from the previous country scope", async () => {
  let resolveOld!: (value: ReturnType<typeof response>) => void;
  vi.mocked(fetchSocialSignals).mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve; }))
    .mockResolvedValueOnce(response([{ ...post, id: 2, text: "Norway update" }]));
  const view = render(<BlueskyFeed country="SE" hours={24} />);
  view.rerender(<BlueskyFeed country="NO" hours={24} />);
  await screen.findByText("Norway update");
  resolveOld(response([post]));
  await waitFor(() => expect(screen.queryByText("Port activity reported")).toBeNull());
});
