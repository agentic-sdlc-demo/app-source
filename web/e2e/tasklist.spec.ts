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

test("stars a list, pins in switcher, switches active list, and persists across reload", async ({ page }) => {
  // Create a second list via API so we have multiple lists
  await page.request.post("/api/lists", {
    data: { name: "Project Roadmap" },
  });

  await page.goto("/");

  // Verify active list is displayed in the switcher trigger
  const switcher = page.getByRole("combobox");
  await expect(switcher).toBeVisible();

  // Star the active list
  const activeListName = await switcher.innerText();
  const starButton = page.getByRole("button", { name: new RegExp(`Star ${activeListName.trim()}`, "i") });
  await expect(starButton).toBeVisible();
  await starButton.click();

  // Verify star button updates to unstar
  await expect(
    page.getByRole("button", { name: new RegExp(`Unstar ${activeListName.trim()}`, "i") }),
  ).toBeVisible();

  // Open list switcher dropdown
  await switcher.click();

  // Verify the list is in the pinned "Starred Lists" group
  const starredGroup = page.getByRole("group", { name: "Starred Lists" });
  await expect(starredGroup).toBeVisible();

  // Switch to "Project Roadmap"
  await page.getByRole("option", { name: "Project Roadmap" }).click();
  await expect(switcher).toContainText("Project Roadmap");

  // Add a task to "Project Roadmap"
  const input = page.getByLabel("New task title");
  await input.fill("Launch v1.0");
  await input.press("Enter");
  await expect(page.getByText("Launch v1.0")).toBeVisible();

  // Reload page to verify localStorage persistence
  await page.reload();

  // Active list should still be "Project Roadmap"
  await expect(page.getByRole("combobox")).toContainText("Project Roadmap");
  await expect(page.getByText("Launch v1.0")).toBeVisible();
});
