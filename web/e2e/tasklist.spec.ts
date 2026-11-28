import { expect, test } from "@playwright/test";

// Exercises the SPEC-001 acceptance criteria end to end against a running
// deployment. Requires `npx playwright install` for browser binaries — not
// run in the sandbox that produced this PR; run it against a real deploy.
test("captures, completes, and deletes a task", async ({ page }) => {
  await page.goto("/");

  const input = page.getByLabel("New task title");
  await input.fill("Write the demo script");
  await input.press("Enter");
  await expect(page.getByText("Write the demo script")).toBeVisible();

  await page.getByLabel("Complete Write the demo script").check();
  await expect(page.getByText(/^Done \(\d+\)$/)).toBeVisible();

  await page.getByRole("button", { name: "Write the demo script" }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Yes, delete" }).click();
  await expect(page.getByText("Write the demo script")).toHaveCount(0);
});

test("stars and prioritizes tasks, then completes and unstars", async ({ page }) => {
  await page.goto("/");

  const input = page.getByLabel("New task title");

  // Create Task A
  await input.fill("Task A");
  await input.press("Enter");
  await expect(page.getByText("Task A")).toBeVisible();

  // Create Task B
  await input.fill("Task B");
  await input.press("Enter");
  await expect(page.getByText("Task B")).toBeVisible();

  // Star Task A
  await page.getByRole("button", { name: "Star Task A" }).click();
  await expect(page.getByRole("button", { name: "Unstar Task A" })).toBeVisible();

  // Verify Task A is ordered before Task B in open tasks
  const openTaskButtons = page.locator(".task-row-main .task-title");
  await expect(openTaskButtons.nth(0)).toHaveText("Task A");
  await expect(openTaskButtons.nth(1)).toHaveText("Task B");

  // Filter by Starred
  await page.getByRole("button", { name: "Starred" }).click();
  await expect(page.getByText("Task A")).toBeVisible();
  await expect(page.getByText("Task B")).not.toBeVisible();

  // Unfilter Starred
  await page.getByRole("button", { name: "Starred" }).click();
  await expect(page.getByText("Task B")).toBeVisible();

  // Complete Task A
  await page.getByLabel("Complete Task A").check();
  await expect(page.getByText(/^Done \(\d+\)$/)).toBeVisible();

  // Expand Done section and verify Task A is completed and unstarred (no star button)
  await page.getByText(/^Done \(\d+\)$/).click();
  await expect(page.getByRole("button", { name: "Star Task A" })).not.toBeVisible();
  await expect(page.getByRole("button", { name: "Unstar Task A" })).not.toBeVisible();
});
