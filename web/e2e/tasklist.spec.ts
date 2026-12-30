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

test("stars a list, verifies switcher pinning, switches active list, and persists across reload", async ({
  page,
  request,
}) => {
  // Create a second list to switch between
  const createRes = await request.post("/api/lists", { data: { name: "Work Projects" } });
  expect(createRes.ok()).toBeTruthy();

  await page.goto("/");

  // 1. Verify default list is selected
  const switcher = page.getByRole("combobox");
  await expect(switcher).toContainText("My Tasks");

  // 2. Star the default list
  const starBtn = page.getByRole("button", { name: "Star My Tasks" });
  await starBtn.click();
  await expect(page.getByRole("button", { name: "Unstar My Tasks" })).toBeVisible();

  // 3. Open list switcher and verify "My Tasks" is in the Starred section
  await switcher.click();
  const starredGroup = page.getByRole("group", { name: "Starred Lists" });
  await expect(starredGroup).toBeVisible();
  await expect(starredGroup).toContainText("My Tasks");

  // 4. Select "Work Projects" from the switcher
  await page.getByRole("option", { name: "Work Projects" }).click();
  await expect(switcher).toContainText("Work Projects");

  // Add a task in "Work Projects"
  const input = page.getByLabel("New task title");
  await input.fill("Launch Q2 Goals");
  await input.press("Enter");
  await expect(page.getByText("Launch Q2 Goals")).toBeVisible();

  // 5. Reload page and verify persistence from localStorage
  await page.reload();
  await expect(page.getByRole("combobox")).toContainText("Work Projects");
  await expect(page.getByText("Launch Q2 Goals")).toBeVisible();
});

test("bulk-deletes completed tasks (including starred) in active list with confirmation, persistence, and list isolation", async ({
  page,
  request,
}) => {
  const suffix = Date.now();
  const list1Name = `Bulk List 1 ${suffix}`;
  const list2Name = `Bulk List 2 ${suffix}`;

  // Seed List 1 and List 2 via API
  const list1Res = await request.post("/api/lists", { data: { name: list1Name } });
  expect(list1Res.ok()).toBeTruthy();
  const list1 = await list1Res.json();

  const list2Res = await request.post("/api/lists", { data: { name: list2Name } });
  expect(list2Res.ok()).toBeTruthy();
  const list2 = await list2Res.json();

  // Seed List 1 tasks: open + unstarred done + starred done
  const l1OpenRes = await request.post(`/api/lists/${list1.id}/tasks`, {
    data: { title: "L1 Keep Open" },
  });
  expect(l1OpenRes.ok()).toBeTruthy();

  const l1DoneRes = await request.post(`/api/lists/${list1.id}/tasks`, {
    data: { title: "L1 Done Unstarred" },
  });
  expect(l1DoneRes.ok()).toBeTruthy();
  const l1Done = await l1DoneRes.json();
  expect((await request.post(`/api/tasks/${l1Done.id}/complete`)).ok()).toBeTruthy();

  const l1StarredDoneRes = await request.post(`/api/lists/${list1.id}/tasks`, {
    data: { title: "L1 Done Starred" },
  });
  expect(l1StarredDoneRes.ok()).toBeTruthy();
  const l1StarredDone = await l1StarredDoneRes.json();
  expect(
    (await request.patch(`/api/tasks/${l1StarredDone.id}`, { data: { starred: true } })).ok(),
  ).toBeTruthy();
  expect((await request.post(`/api/tasks/${l1StarredDone.id}/complete`)).ok()).toBeTruthy();

  // Seed List 2 tasks: open + done
  const l2OpenRes = await request.post(`/api/lists/${list2.id}/tasks`, {
    data: { title: "L2 Keep Open" },
  });
  expect(l2OpenRes.ok()).toBeTruthy();

  const l2DoneRes = await request.post(`/api/lists/${list2.id}/tasks`, {
    data: { title: "L2 Keep Done" },
  });
  expect(l2DoneRes.ok()).toBeTruthy();
  const l2Done = await l2DoneRes.json();
  expect((await request.post(`/api/tasks/${l2Done.id}/complete`)).ok()).toBeTruthy();

  await page.goto("/");

  // Select seeded List 1 via combobox
  const switcher = page.getByRole("combobox");
  await switcher.click();
  await page.getByRole("option", { name: list1Name }).click();
  await expect(switcher).toContainText(list1Name);
  await expect(page.getByText("L1 Keep Open")).toBeVisible();
  await expect(page.getByText("Done (2)")).toBeVisible();

  // Cancel confirmation preserves completed tasks
  await page.getByRole("button", { name: "Delete all completed" }).click();
  await expect(page.getByRole("group", { name: "Confirm delete all completed tasks" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Delete all completed" })).toBeVisible();

  // Expand Done <details> via <summary> before asserting completed rows
  await page.getByText("Done (2)").click();
  await expect(page.getByText("L1 Done Unstarred")).toBeVisible();
  await expect(page.getByText("L1 Done Starred")).toBeVisible();

  // Confirm bulk deletion
  await page.getByRole("button", { name: "Delete all completed" }).click();
  await page.getByRole("button", { name: "Yes, delete all" }).click();

  await expect(page.getByRole("status")).toContainText("Deleted 2 completed tasks");
  await expect(page.getByText(/^Done \(\d+\)$/)).toHaveCount(0);
  await expect(page.getByText("L1 Done Unstarred")).toHaveCount(0);
  await expect(page.getByText("L1 Done Starred")).toHaveCount(0);
  await expect(page.getByText("L1 Keep Open")).toBeVisible();

  // Verify permanent deletion persists across page reload
  await page.reload();
  await expect(page.getByRole("combobox")).toContainText(list1Name);
  await expect(page.getByText("L1 Keep Open")).toBeVisible();
  await expect(page.getByText(/^Done \(\d+\)$/)).toHaveCount(0);
  await expect(page.getByText("L1 Done Unstarred")).toHaveCount(0);
  await expect(page.getByText("L1 Done Starred")).toHaveCount(0);

  // Switch to List 2 and verify its open and completed tasks remain intact
  await page.getByRole("combobox").click();
  await page.getByRole("option", { name: list2Name }).click();
  await expect(page.getByRole("combobox")).toContainText(list2Name);
  await expect(page.getByText("L2 Keep Open")).toBeVisible();
  await expect(page.getByText("Done (1)")).toBeVisible();
  await page.getByText("Done (1)").click();
  await expect(page.getByText("L2 Keep Done")).toBeVisible();
});
