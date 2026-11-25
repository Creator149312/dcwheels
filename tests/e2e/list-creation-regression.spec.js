const { test, expect } = require("@playwright/test");

test.beforeEach(async ({ page }) => {
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({
      json: { user: { id: "test-user", name: "test-user" }, expires: "2099-01-01T00:00:00.000Z" },
    })
  );
  await page.route("**/api/wheel/suggest?**", (route) => route.fulfill({ json: { suggestions: [] } }));
});

test("saves a ranked list and navigates even if draft cleanup fails", async ({ page }) => {
  let payload;
  await page.route("**/api/unifiedlist", async (route) => {
    payload = route.request().postDataJSON();
    await route.fulfill({ status: 201, json: { url: "/lists/test-list-123" } });
  });
  await page.route("**/lists/test-list-123**", (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<html><body>Saved list</body></html>" })
  );
  await page.goto("/lists/create");
  await page.getByLabel("List Name").fill("Test list");
  await expect(page.getByRole("button", { name: /spin/i })).toHaveCount(0);
  await page.evaluate(() => {
    const original = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function (key) {
      if (key === "SpinpapaListDraft") throw new Error("storage unavailable");
      return original.call(this, key);
    };
  });
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await page.waitForURL("**/lists/test-list-123");
  expect(payload.format).toBe("ranked");
});

test("keeps the draft and reports a failed save", async ({ page }) => {
  await page.route("**/api/unifiedlist", (route) =>
    route.fulfill({ status: 500, json: { error: "Save failed" } })
  );
  await page.goto("/lists/create");
  await page.getByLabel("List Name").fill("Unsent list");
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(page.getByText("Save failed", { exact: true })).toBeVisible();
  await expect(page.getByLabel("List Name")).toHaveValue("Unsent list");
  await expect(page).toHaveURL(/\/lists\/create/);
});

test("does not submit twice when the server omits the saved list link", async ({ page }) => {
  let submissions = 0;
  await page.route("**/api/unifiedlist", (route) => {
    submissions += 1;
    return route.fulfill({ status: 201, json: {} });
  });
  await page.goto("/lists/create");
  await page.getByLabel("List Name").fill("Saved without link");
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(page.getByText("Your list was saved, but its link was not returned. Find it in your profile before trying again.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Saved", exact: true })).toBeDisabled();
  expect(submissions).toBe(1);
});

test("keeps bulk input when the list is at capacity", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("SpinpapaListDraft", JSON.stringify({
      name: "Capacity test",
      format: "ranked",
      items: Array.from({ length: 249 }, (_, index) => ({
        type: "word", word: `Item ${index}`, draftId: `item-${index}`,
      })),
    }));
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/lists/create");
  await expect(page.getByText("249 items", { exact: true }).first()).toBeVisible();
  await page.getByTitle("Paste items in bulk").click();
  const bulkInput = page.getByPlaceholder(/Spider-Man/);
  await bulkInput.fill("First\nSecond");
  await page.getByRole("button", { name: "Add Items", exact: true }).click();
  await expect(bulkInput).toHaveValue("First\nSecond");
  await expect(page.getByText(/Only 1 more item can be added/)).toBeVisible();
});

test("places an unranked item into a tier on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/lists/create");
  await page.getByRole("button", { name: "Tier Board", exact: true }).click();
  const search = page.getByPlaceholder("Add item or search catalog...");
  await search.fill("Example item");
  await search.press("Enter");
  await expect(page.getByText("1 left", { exact: true })).toBeVisible();
  await page.getByTitle("Place in Tier S", { exact: true }).click();
  await expect(page.getByText("1 left", { exact: true })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() =>
    JSON.parse(localStorage.getItem("SpinpapaListDraft") || "null")?.items?.[0]?.tier
  )).toBe("S");
});

test("edits a saved list locally and persists all changes in one request", async ({ page }) => {
  const savedUrl = "/lists/example-list-list-edit-1";
  let saveRequest;
  await page.route("**/api/unifiedlist/list-edit-1**", async (route) => {
    if (route.request().method() === "GET") {
      return route.fulfill({
        json: {
          list: {
            id: "list-edit-1",
            slug: "example-list-list-edit-1",
            userId: "test-user",
            name: "Example List",
            description: "Original description",
            tags: ["existing"],
            format: "ranked",
            isPublic: true,
            updatedAt: "2026-01-02T03:04:05.000Z",
            items: [
              { _id: "item-1", type: "word", word: "First", wordData: "", rank: 1 },
            ],
          },
        },
      });
    }
    if (route.request().method() === "PUT") {
      saveRequest = route.request().postDataJSON();
      return route.fulfill({
        json: {
          list: { id: "list-edit-1", name: saveRequest.name, slug: "example-list-list-edit-1", items: saveRequest.items },
        },
      });
    }
    return route.fulfill({ status: 405 });
  });
  await page.route("**/lists/example-list-list-edit-1", (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<html><body>Updated list</body></html>" })
  );
  await page.goto("/lists/create?edit=list-edit-1");
  await expect(page.getByLabel("List Name")).toHaveValue("Example List");
  await expect(page.getByText("First", { exact: true }).first()).toBeVisible();
  await page.getByPlaceholder("Add item or search catalog...").fill("Second");
  await page.getByPlaceholder("Add item or search catalog...").press("Enter");
  await expect(page.getByText("Second", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Save changes", exact: true }).first().click();
  await page.waitForURL(`**${savedUrl}`);
  expect(saveRequest.expectedUpdatedAt).toBe("2026-01-02T03:04:05.000Z");
  expect(saveRequest.tags).toEqual(["existing"]);
  expect(saveRequest.items).toHaveLength(2);
  expect(saveRequest.items[0]._id).toBe("item-1");
  expect(saveRequest.items[1].word).toBe("Second");
});

test("keeps local edits and requires reload when the saved list changed elsewhere", async ({ page }) => {
  await page.route("**/api/unifiedlist/list-conflict**", async (route) => {
    if (route.request().method() === "GET") {
      return route.fulfill({
        json: {
          list: {
            id: "list-conflict",
            slug: "conflicted-list",
            userId: "test-user",
            name: "Conflict List",
            format: "ranked",
            updatedAt: "2026-01-02T03:04:05.000Z",
            items: [{ _id: "item-1", type: "word", word: "First", wordData: "" }],
          },
        },
      });
    }
    return route.fulfill({ status: 409, json: { error: "This list changed while you were editing." } });
  });
  await page.goto("/lists/create?edit=list-conflict");
  await expect(page.getByLabel("List Name")).toHaveValue("Conflict List");
  await page.getByLabel("List Name").fill("My local edit");
  await page.getByRole("button", { name: "Save changes", exact: true }).first().click();
  await expect(page.getByText("This list changed while you were editing.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save changes", exact: true }).first()).toBeDisabled();
  await expect(page.getByLabel("List Name")).toHaveValue("My local edit");
  await expect(page.getByRole("button", { name: "Reload list", exact: true })).toBeVisible();
});
