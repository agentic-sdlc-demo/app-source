import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Express } from "express";
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";

let app: Express;
let listId: string;
let dbInstance: any;
let migrateSchemaFn: () => void;

beforeAll(async () => {
  process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "tasklist-")), "test.db");
  const mod = await import("../src/app");
  const dbMod = await import("../src/db");
  dbInstance = dbMod.db;
  migrateSchemaFn = dbMod.migrateSchema;
  app = mod.createApp();
  const res = await request(app).get("/api/lists");
  listId = res.body.items[0].id;
});

describe("task lifecycle", () => {
  it("creates, completes, and reopens a task", async () => {
    const create = await request(app).post(`/api/lists/${listId}/tasks`).send({ title: "Buy milk" });
    expect(create.status).toBe(201);
    const id = create.body.id;
    expect(create.body.status).toBe("open");
    expect(create.body.starred).toBe(false);

    const complete = await request(app).post(`/api/tasks/${id}/complete`);
    expect(complete.status).toBe(200);
    expect(complete.body.status).toBe("done");
    expect(complete.body.completedAt).not.toBeNull();
    expect(complete.body.starred).toBe(false);

    const conflict = await request(app).post(`/api/tasks/${id}/complete`);
    expect(conflict.status).toBe(409);

    const reopen = await request(app).post(`/api/tasks/${id}/reopen`);
    expect(reopen.status).toBe(200);
    expect(reopen.body.status).toBe("open");
    expect(reopen.body.completedAt).toBeNull();
    expect(reopen.body.starred).toBe(false);
  });

  it("filters by status and priority together (AND, not OR)", async () => {
    await request(app).post(`/api/lists/${listId}/tasks`).send({ title: "Low prio", priority: "low" });
    await request(app).post(`/api/lists/${listId}/tasks`).send({ title: "High prio", priority: "high" });
    const res = await request(app).get(`/api/lists/${listId}/tasks?status=open&priority=high`);
    expect(res.status).toBe(200);
    expect(
      res.body.items.every((t: { status: string; priority: string }) => t.status === "open" && t.priority === "high"),
    ).toBe(true);
  });

  it("deletes a task", async () => {
    const create = await request(app).post(`/api/lists/${listId}/tasks`).send({ title: "Temp" });
    const id = create.body.id;
    const del = await request(app).delete(`/api/tasks/${id}`);
    expect(del.status).toBe(204);
    const patch = await request(app).patch(`/api/tasks/${id}`).send({ title: "x" });
    expect(patch.status).toBe(404);
  });

  it("returns 400 for a title over 200 chars", async () => {
    const res = await request(app)
      .post(`/api/lists/${listId}/tasks`)
      .send({ title: "x".repeat(201) });
    expect(res.status).toBe(400);
  });

  it("404s for an unknown list", async () => {
    const res = await request(app).get("/api/lists/does-not-exist/tasks");
    expect(res.status).toBe(404);
  });
});

describe("starred tasks persistence and schema (TAS-12)", () => {
  it("defaults newly created tasks to starred: false", async () => {
    const res = await request(app).post(`/api/lists/${listId}/tasks`).send({ title: "Default starred task" });
    expect(res.status).toBe(201);
    expect(res.body.starred).toBe(false);

    const row = dbInstance.prepare("SELECT starred FROM tasks WHERE id = ?").get(res.body.id) as { starred: number };
    expect(row.starred).toBe(0);
  });

  it("enforces check constraint rejecting invalid starred values", () => {
    expect(() => {
      dbInstance
        .prepare(
          `INSERT INTO tasks (id, listId, title, status, priority, dueDate, starred, createdAt, updatedAt)
           VALUES ('invalid-starred', ?, 'Test', 'open', 'medium', NULL, 2, '2026-01-01', '2026-01-01')`,
        )
        .run(listId);
    }).toThrow();
  });

  it("runs boot migration idempotently", () => {
    expect(() => migrateSchemaFn()).not.toThrow();
  });
});

describe("starred tasks API mutations (TAS-13)", () => {
  it("stars and unstars a task via PATCH", async () => {
    const create = await request(app).post(`/api/lists/${listId}/tasks`).send({ title: "Star me" });
    const id = create.body.id;

    const starRes = await request(app).patch(`/api/tasks/${id}`).send({ starred: true });
    expect(starRes.status).toBe(200);
    expect(starRes.body.starred).toBe(true);

    const dbRow1 = dbInstance.prepare("SELECT starred FROM tasks WHERE id = ?").get(id) as { starred: number };
    expect(dbRow1.starred).toBe(1);

    const unstarRes = await request(app).patch(`/api/tasks/${id}`).send({ starred: false });
    expect(unstarRes.status).toBe(200);
    expect(unstarRes.body.starred).toBe(false);

    const dbRow2 = dbInstance.prepare("SELECT starred FROM tasks WHERE id = ?").get(id) as { starred: number };
    expect(dbRow2.starred).toBe(0);
  });

  it("rejects non-boolean starred with 400 validation_error", async () => {
    const create = await request(app).post(`/api/lists/${listId}/tasks`).send({ title: "Invalid star" });
    const res = await request(app).patch(`/api/tasks/${create.body.id}`).send({ starred: "yes" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_error");
  });

  it("automatically resets starred to false upon completion", async () => {
    const create = await request(app).post(`/api/lists/${listId}/tasks`).send({ title: "Complete star" });
    const id = create.body.id;

    await request(app).patch(`/api/tasks/${id}`).send({ starred: true });
    const completeRes = await request(app).post(`/api/tasks/${id}/complete`);
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.status).toBe("done");
    expect(completeRes.body.starred).toBe(false);

    const dbRow = dbInstance.prepare("SELECT starred FROM tasks WHERE id = ?").get(id) as { starred: number };
    expect(dbRow.starred).toBe(0);
  });
});

describe("starred tasks list sorting and filtering (TAS-14)", () => {
  it("sorts starred tasks before unstarred tasks, then createdAt DESC", async () => {
    // Create task 1 (unstarred)
    const t1 = await request(app).post(`/api/lists/${listId}/tasks`).send({ title: "Sort Task 1" });
    // Create task 2 (starred)
    const t2 = await request(app).post(`/api/lists/${listId}/tasks`).send({ title: "Sort Task 2" });
    await request(app).patch(`/api/tasks/${t2.body.id}`).send({ starred: true });
    // Create task 3 (unstarred, created after t1)
    const t3 = await request(app).post(`/api/lists/${listId}/tasks`).send({ title: "Sort Task 3" });

    const res = await request(app).get(`/api/lists/${listId}/tasks`);
    expect(res.status).toBe(200);
    const items = res.body.items as Array<{ id: string; starred: boolean; title: string }>;

    // Find indices of our tasks
    const idx2 = items.findIndex((t) => t.id === t2.body.id);
    const idx3 = items.findIndex((t) => t.id === t3.body.id);
    const idx1 = items.findIndex((t) => t.id === t1.body.id);

    expect(idx2).toBeLessThan(idx3);
    expect(idx3).toBeLessThan(idx1);
    expect(items[idx2].starred).toBe(true);
    expect(items[idx3].starred).toBe(false);
    expect(items[idx1].starred).toBe(false);
  });

  it("filters tasks with ?starred=true and ?starred=false", async () => {
    const starredOnly = await request(app).get(`/api/lists/${listId}/tasks?starred=true`);
    expect(starredOnly.status).toBe(200);
    expect(starredOnly.body.items.length).toBeGreaterThan(0);
    expect(starredOnly.body.items.every((t: { starred: boolean }) => t.starred === true)).toBe(true);

    const unstarredOnly = await request(app).get(`/api/lists/${listId}/tasks?starred=false`);
    expect(unstarredOnly.status).toBe(200);
    expect(unstarredOnly.body.items.length).toBeGreaterThan(0);
    expect(unstarredOnly.body.items.every((t: { starred: boolean }) => t.starred === false)).toBe(true);
  });

  it("returns 400 for invalid starred query parameter", async () => {
    const res = await request(app).get(`/api/lists/${listId}/tasks?starred=invalid`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_error");
  });
});
