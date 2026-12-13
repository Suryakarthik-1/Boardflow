import { test, expect } from "@playwright/test";

test("home opens a real board from the primary action", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("A whiteboard for work in progress.");
  await expect(page.getByRole("figure", { name: "Website launch workshop example" })).toBeVisible();
  await page.getByRole("button", { name: "Start a board" }).first().click();
  await expect(page).toHaveURL(/\/canvas\/[^?]+\?token=/);
  await expect(page.getByRole("button", { name: "Share this board" })).toBeVisible();
});

test("home fits narrow screens and exposes a retry when creation fails", async ({ page }) => {
  await page.route("**/api/rooms", (route) => route.fulfill({ status: 503, json: { error: "test outage" } }));
  await page.goto("/");
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const start = page.getByRole("button", { name: "Start a board" }).first();
  expect((await start.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await start.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toContainText("Couldn't create a board");
  await expect(start).toBeEnabled();
});
