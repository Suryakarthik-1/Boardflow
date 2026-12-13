/// <reference types="node" />
import { test, expect } from "@playwright/test";

const peerOrigin = process.env.BOARDFLOW_PEER_ORIGIN;

test("independent servers share edits, presence and comments through Redis", async ({ page, browser, request }) => {
  test.skip(!peerOrigin, "Requires two live Boardflow servers, Redis and a shared MongoDB");
  const response = await request.post("/api/rooms", { data: { name: "Cross-instance board", guestName: "Alice" } });
  expect(response.ok()).toBeTruthy();
  const { room, shareToken } = await response.json();
  const path = `/canvas/${room.id}?token=${shareToken}`;
  const aliceUrl = `${path}&name=Alice`;
  const bobUrl = `${peerOrigin}${path}&name=Bob`;
  const peer = await browser.newPage();
  try {
    await page.goto(aliceUrl);
    await expect(page.getByRole("button", { name: "Canvas AI" })).toBeVisible();
    await peer.goto(bobUrl);
    await expect(peer.getByTitle("Alice", { exact: true })).toBeVisible();
    await expect(page.getByTitle("Bob", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Canvas AI" }).click();
    await page.getByLabel("AI feature").selectOption("generate");
    await page.getByLabel("What should AI create?").fill("Redis relays this note");
    await page.getByRole("button", { name: "Run AI" }).click();
    await page.getByRole("button", { name: "Insert on canvas" }).click();
    await expect(peer.locator(".tl-shape").getByText("Redis relays this note")).toBeVisible();
    await page.mouse.move(430, 280);
    await expect(peer.locator(".tl-collaborator__cursor").getByText("Alice")).toBeVisible();
    await peer.getByRole("button", { name: "Board comments" }).click();
    await peer.getByLabel("New comment").fill("Replying from server B");
    await peer.getByRole("button", { name: "Post comment" }).click();
    await expect(page.getByRole("button", { name: "Open comment: Replying from server B" })).toBeVisible();
    await peer.close();
    await expect(page.getByTitle("Bob", { exact: true })).toHaveCount(0);

    const fresh = await browser.newPage();
    try {
      await fresh.goto(bobUrl);
      await expect(fresh.locator(".tl-shape").getByText("Redis relays this note")).toBeVisible();
      await expect(fresh.getByRole("button", { name: "Open comment: Replying from server B" })).toBeVisible();
    } finally { await fresh.close(); }
  } finally { await peer.close(); }
});
