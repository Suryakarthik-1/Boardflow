import { test, expect, type APIRequestContext, type Page, type WebSocketRoute } from "@playwright/test";

async function createBoard(request: APIRequestContext) {
  const response = await request.post("/api/rooms", {
    data: { name: "Planning board", guestName: "Alice" },
  });
  expect(response.ok(), `create board returned HTTP ${response.status()}`).toBeTruthy();
  const { room, shareToken } = await response.json();
  return `/canvas/${room.id}?token=${shareToken}`;
}

async function generateNote(page: Page, text: string) {
  await page.getByRole("button", { name: "Canvas AI" }).click();
  await page.getByLabel("AI feature").selectOption("generate");
  await page.getByLabel("What should AI create?").fill(text);
  await page.getByRole("button", { name: "Run AI" }).click();
  await page.getByRole("button", { name: "Insert on canvas" }).click();
}

test("canvas controls draw with no third-party assets", async ({ page, request, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await page.route("**/*", (route) => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  await page.goto(await createBoard(request));
  const rectangle = page.getByRole("button", { name: "Rectangle", exact: true });
  const icon = rectangle.locator(".tlui-icon").first();
  await expect(icon).toBeVisible();
  await expect.poll(async () => icon.evaluate(async (element) => {
    const mask = getComputedStyle(element).maskImage;
    const source = mask.match(/url\(["']?([^"')]+)/)?.[1];
    if (!source) return false;
    try {
      const image = new Image();
      image.src = source;
      await image.decode();
      return image.naturalWidth > 0;
    } catch { return false; }
  }), { timeout: 5000 }).toBe(true);
  await rectangle.click();
  await page.mouse.move(280, 270);
  await page.mouse.down();
  await page.mouse.move(430, 350, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('.tl-shape[data-shape-type="geo"]')).toHaveCount(1);
});

test("board actions remain reachable on a phone", async ({ page, request }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto(await createBoard(request));
  // Firefox and Chromium can pick differently sized fallback fonts on CI hosts.
  await page.addStyleTag({ content: ".board-actions button { font-family: monospace !important; font-size: 16px !important; }" });
  for (const [action, close] of [
    ["Canvas AI", "Close Canvas AI"], ["Version history", "Close Version history"],
    ["Board comments", "Close Board comments"], ["Search board", "Close Search board"],
    ["Share this board", "Close dialog"],
  ]) {
    const button = page.getByRole("button", { name: action, exact: true });
    await expect(button).toBeInViewport({ ratio: 1 });
    await button.click();
    if (action === "Share this board") {
      await expect(page.getByRole("dialog", { name: "Share board" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(button).toBeFocused();
      continue;
    }
    await page.getByRole("button", { name: close, exact: true }).click();
  }
});

test("AI generates a note that becomes part of the canvas summary", async ({ page, request }) => {
  await page.goto(await createBoard(request));
  await generateNote(page, "Plan the launch");
  await expect(page.locator(".tl-shape").getByText("Plan the launch")).toBeVisible();

  await page.getByRole("button", { name: "Canvas AI" }).click();
  await page.getByLabel("AI feature").selectOption("summary");
  await page.getByRole("button", { name: "Run AI" }).click();
  await expect(page.getByRole("dialog").getByText(/Plan the launch/)).toBeVisible();
});

test("AI explains the canvas, builds a roadmap and extracts tasks", async ({ page, request }) => {
  await page.goto(await createBoard(request));
  await generateNote(page, "Check signup on a phone");
  await page.getByRole("button", { name: "Canvas AI" }).click();
  const cases = [
    ["explain", /This board has 1 objects/],
    ["roadmap", /Phase 1.*Check signup on a phone/],
    ["tasks", /Check signup on a phone/],
  ] as const;
  for (const [feature, output] of cases) {
    await page.getByLabel("AI feature").selectOption(feature);
    await page.getByRole("button", { name: "Run AI" }).click();
    await expect(page.getByRole("region", { name: "AI result" })).toContainText(output);
  }
});

test("fresh guests share one document and offline edits rejoin it", async ({ browser, page, request }) => {
  const url = await createBoard(request);
  const peer = await browser.newContext();
  try {
    const bob = await peer.newPage();
    // Browser offline emulation does not consistently close an open socket.
    let boardSocket: WebSocketRoute | undefined;
    let disconnected = false;
    await bob.routeWebSocket(/\/ws\//, (socket) => {
      if (disconnected) socket.close();
      else {
        boardSocket = socket;
        socket.connectToServer();
      }
    });
    await Promise.all([page.goto(`${url}&name=Alice`), bob.goto(`${url}&name=Bob`)]);
    await expect(page.getByTitle("Bob", { exact: true })).toBeVisible();
    await expect(bob.getByTitle("Alice", { exact: true })).toBeVisible();
    await generateNote(page, "Shared launch note");
    await expect(bob.locator(".tl-shape").getByText("Shared launch note")).toBeVisible();
    await page.mouse.move(450, 280);
    await expect(bob.locator(".tl-collaborator__cursor").getByText("Alice")).toBeVisible();
    await expect(bob.locator(".tl-collaborator__shape-indicator")).toHaveCount(1);

    disconnected = true;
    expect(boardSocket).toBeDefined();
    boardSocket?.close();
    await expect(bob.getByTitle("Reconnecting...", { exact: true })).toBeVisible();
    // Drawing stays local until the WebSocket reconnects.
    await bob.keyboard.press("Escape");
    await bob.keyboard.press("r");
    await bob.mouse.move(250, 250);
    await bob.mouse.down();
    await bob.mouse.move(360, 320, { steps: 5 });
    await bob.mouse.up();
    await expect(bob.locator('.tl-shape[data-shape-type="geo"]')).toHaveCount(1);
    await expect(page.locator('.tl-shape[data-shape-type="geo"]')).toHaveCount(0);
    await bob.reload();
    await expect(bob.locator('.tl-shape[data-shape-type="geo"]')).toHaveCount(1);
    await expect(bob.getByTitle("Reconnecting...", { exact: true })).toBeVisible();
    disconnected = false;
    await expect(page.locator('.tl-shape[data-shape-type="geo"]')).toHaveCount(1, { timeout: 15_000 });
    await bob.reload();
    await expect(bob.locator('.tl-shape[data-shape-type="geo"]')).toHaveCount(1);
  } finally {
    await peer.close();
  }
});

test("board search ranks and locates matching canvas notes", async ({ page, request }) => {
  await page.goto(await createBoard(request));
  await generateNote(page, "Review the launch checklist");
  await generateNote(page, "Order coffee for the workshop");
  await page.getByRole("button", { name: "Search board" }).click();
  await page.getByLabel("Search query").fill("launch checklist");
  await page.getByRole("button", { name: "Find matches" }).click();
  const matches = page.getByRole("list", { name: "Matching shapes" });
  await expect(matches.getByRole("button").first()).toHaveText("Review the launch checklist");
  await matches.getByRole("button").first().click();
  await expect(page.getByRole("dialog", { name: "Search board" })).not.toBeVisible();
  await expect(page.locator(".tl-shape").getByText("Review the launch checklist").first()).toBeVisible();
});

test("comments are pinned to the board and replies survive reload", async ({ page, request, browser }) => {
  const url = await createBoard(request);
  const peer = await browser.newPage();
  try {
    await page.goto(`${url}&name=Alice`);
    await generateNote(page, "Check signup on mobile");
    await page.getByRole("button", { name: "Board comments" }).click();
    await page.getByLabel("New comment").fill("Can we ship this Friday?");
    await page.getByRole("button", { name: "Post comment" }).click();
    await peer.goto(`${url}&name=Bob`);
    await peer.getByRole("button", { name: "Open comment: Can we ship this Friday?" }).click();
    await peer.getByLabel("Reply").fill("Yes, after the phone test.");
    await peer.getByRole("button", { name: "Post reply" }).click();
    await expect(page.getByText("Yes, after the phone test.", { exact: true })).toBeVisible();
    await peer.reload();
    await peer.getByRole("button", { name: "Open comment: Can we ship this Friday?" }).click();
    await expect(peer.getByText("Yes, after the phone test.", { exact: true })).toBeVisible();
    await peer.getByRole("button", { name: "Resolve thread" }).click();
    await expect(page.getByRole("button", { name: "Open comment: Can we ship this Friday?" })).toHaveCount(0);
  } finally {
    await peer.close();
  }
});

test("a named version can be restored and the restore can be undone", async ({ page, request, browser }) => {
  const url = await createBoard(request);
  await page.goto(url);
  await generateNote(page, "Original plan");
  await page.getByRole("button", { name: "Version history" }).click();
  await page.getByLabel("Version name").fill("Before edits");
  await page.getByRole("button", { name: "Save version" }).click();
  await expect(page.getByRole("dialog").getByText("Before edits", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Close Version history" }).click();

  await generateNote(page, "Later addition");
  const note = (text: string) => page.locator(".tl-shape").getByText(text, { exact: true });
  await expect(note("Later addition")).toBeVisible();
  await page.getByRole("button", { name: "Version history" }).click();
  await page.getByRole("button", { name: "Restore Before edits" }).click();
  await page.getByRole("button", { name: "Confirm restore" }).click();
  await expect(note("Original plan")).toHaveCount(1);
  await expect(note("Later addition")).toHaveCount(0);

  const peer = await browser.newPage();
  try {
    await peer.goto(url);
    await expect(peer.locator(".tl-shape").getByText("Original plan", { exact: true })).toHaveCount(1);
    await expect(peer.locator(".tl-shape").getByText("Later addition", { exact: true })).toHaveCount(0);

    await page.mouse.click(250, 250);
    await page.keyboard.press("Control+z");
    await expect(note("Later addition")).toBeVisible();
    await expect(peer.locator(".tl-shape").getByText("Later addition", { exact: true })).toBeVisible();
  } finally {
    await peer.close();
  }
});