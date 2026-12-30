import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import Database from "better-sqlite3";
import { Express } from "express";
import request from "supertest";
import { beforeAll, describe, expect, it, vi } from "vitest";

let app: Express;
let listId: string;
let db: Database.Database;
let migrateSchema: (database?: Database.Database) => void;

beforeAll(async () => {
  process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "tasklist-")), "test.db");
  const dbMod = await import("../src/db");
  db = dbMod.db;
  migrateSchema = dbMod.migrateSchema;
  const mod = await import("../src/app");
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

    const complete = await request(app).post(`/api/tasks/${id}/complete`);
    expect(complete.status).toBe(200);
    expect(complete.body.status).toBe("done");
    expect(complete.body.completedAt).not.toBeNull();

    const conflict = await request(app).post(`/api/tasks/${id}/complete`);
    expect(conflict.status).toBe(409);

    const reopen = await request(app).post(`/api/tasks/${id}/reopen`);
    expect(reopen.status).toBe(200);
    expect(reopen.body.status).toBe("open");
    expect(reopen.body.completedAt).toBeNull();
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

describe("starred tasks and top-pinning (TAS-40, TAS-41, TAS-44)", () => {
  it("safely adds starred column if absent on boot migration", () => {
    const legacyDbPath = join(mkdtempSync(join(tmpdir(), "legacy-tasks-")), "legacy.db");
    const legacyDb = new Database(legacyDbPath);
    legacyDb.exec(`
      CREATE TABLE tasks (
        id TEXT PRIMARY KEY,
        listId TEXT NOT NULL,
        title TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        priority TEXT NOT NULL DEFAULT 'medium',
        dueDate TEXT,
        createdAt TEXT NOT NULL,
        updatedAt TEXT NOT NULL,
        completedAt TEXT
      );
      INSERT INTO tasks (id, listId, title, status, priority, dueDate, createdAt, updatedAt, completedAt)
      VALUES ('legacy-t1', 'l1', 'Legacy Task', 'open', 'medium', NULL, '2026-01-01', '2026-01-01', NULL);
    `);

    migrateSchema(legacyDb);

    const cols = legacyDb.prepare("PRAGMA table_info(tasks)").all() as { name: string }[];
    expect(cols.some((c) => c.name === "starred")).toBe(true);

    const row = legacyDb.prepare("SELECT * FROM tasks WHERE id = 'legacy-t1'").get() as { starred: number };
    expect(row.starred).toBe(0);

    // Idempotent: running again does not throw
    expect(() => migrateSchema(legacyDb)).not.toThrow();
    legacyDb.close();
  });

  it("defaults starred to false on task creation", async () => {
    const res = await request(app).post(`/api/lists/${listId}/tasks`).send({ title: "New unstarred task" });
    expect(res.status).toBe(201);
    expect(res.body.starred).toBe(false);
  });

  it("patches task with starred: true, updates updatedAt, and emits structured audit log", async () => {
    const create = await request(app).post(`/api/lists/${listId}/tasks`).send({ title: "Task to star" });
    const taskId = create.body.id;
    const initialUpdatedAt = create.body.updatedAt;

    await new Promise((r) => setTimeout(r, 10));

    const logSpy = vi.spyOn(console, "log");
    try {
      const patchRes = await request(app).patch(`/api/tasks/${taskId}`).send({ starred: true });
      expect(patchRes.status).toBe(200);
      expect(patchRes.body.starred).toBe(true);
      expect(new Date(patchRes.body.updatedAt).getTime()).toBeGreaterThanOrEqual(new Date(initialUpdatedAt).getTime());

      const auditCall = logSpy.mock.calls.find((call) => {
        try {
          const parsed = JSON.parse(call[0]);
          return parsed.action === "task.update" && parsed.entityId === taskId;
        } catch {
          return false;
        }
      });
      expect(auditCall).toBeDefined();
    } finally {
      logSpy.mockRestore();
    }
  });

  it("patches task with starred: false", async () => {
    const create = await request(app).post(`/api/lists/${listId}/tasks`).send({ title: "Task to unstar" });
    const taskId = create.body.id;
    await request(app).patch(`/api/tasks/${taskId}`).send({ starred: true });
    const patchRes = await request(app).patch(`/api/tasks/${taskId}`).send({ starred: false });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.starred).toBe(false);
  });

  it("rejects PATCH with invalid starred types", async () => {
    const create = await request(app).post(`/api/lists/${listId}/tasks`).send({ title: "Type check" });
    const taskId = create.body.id;

    const resStr = await request(app).patch(`/api/tasks/${taskId}`).send({ starred: "yes" });
    expect(resStr.status).toBe(400);
    expect(resStr.body.error.code).toBe("validation_error");

    const resNum = await request(app).patch(`/api/tasks/${taskId}`).send({ starred: 1 });
    expect(resNum.status).toBe(400);
    expect(resNum.body.error.code).toBe("validation_error");
  });

  it("returns starred tasks before unstarred tasks for open and done tasks", async () => {
    const t1 = await request(app).post(`/api/lists/${listId}/tasks`).send({ title: "Sort T1 (older)" });
    await new Promise((r) => setTimeout(r, 10));
    const t2 = await request(app).post(`/api/lists/${listId}/tasks`).send({ title: "Sort T2 (newer)" });

    // Star t1
    await request(app).patch(`/api/tasks/${t1.body.id}`).send({ starred: true });

    // Open tasks list
    const openRes = await request(app).get(`/api/lists/${listId}/tasks?status=open`);
    expect(openRes.status).toBe(200);
    const openIds = openRes.body.items.map((t: { id: string }) => t.id);
    expect(openIds.indexOf(t1.body.id)).toBeLessThan(openIds.indexOf(t2.body.id));
    expect(openRes.body.items.find((t: { id: string }) => t.id === t1.body.id).starred).toBe(true);
    expect(openRes.body.items.find((t: { id: string }) => t.id === t2.body.id).starred).toBe(false);

    // Complete both tasks
    await request(app).post(`/api/tasks/${t1.body.id}/complete`);
    await new Promise((r) => setTimeout(r, 10));
    await request(app).post(`/api/tasks/${t2.body.id}/complete`);

    // Done tasks list
    const doneRes = await request(app).get(`/api/lists/${listId}/tasks?status=done`);
    expect(doneRes.status).toBe(200);
    const doneIds = doneRes.body.items.map((t: { id: string }) => t.id);
    expect(doneIds.indexOf(t1.body.id)).toBeLessThan(doneIds.indexOf(t2.body.id));
    expect(doneRes.body.items.find((t: { id: string }) => t.id === t1.body.id).starred).toBe(true);
    expect(doneRes.body.items.find((t: { id: string }) => t.id === t2.body.id).starred).toBe(false);
  });
});

describe("bulk delete completed tasks", () => {
  function seedList(name: string): string {
    const id = randomUUID();
    const now = new Date().toISOString();
    db.prepare("INSERT INTO lists (id, name, starred, createdAt, updatedAt) VALUES (?, ?, 0, ?, ?)").run(
      id,
      name,
      now,
      now,
    );
    return id;
  }

  function seedTask(
    targetListId: string,
    title: string,
    status: "open" | "done",
    starred = false,
  ): string {
    const id = randomUUID();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO tasks (id, listId, title, status, priority, dueDate, starred, createdAt, updatedAt, completedAt)
       VALUES (?, ?, ?, ?, 'medium', NULL, ?, ?, ?, ?)`,
    ).run(id, targetListId, title, status, starred ? 1 : 0, now, now, status === "done" ? now : null);
    return id;
  }

  it("deletes unstarred and starred completed tasks in target list while preserving open tasks and other lists", async () => {
    const targetListId = seedList("Target List");
    const otherListId = seedList("Other List");

    const openTarget = seedTask(targetListId, "Keep open", "open", false);
    const openStarredTarget = seedTask(targetListId, "Keep open starred", "open", true);
    seedTask(targetListId, "Delete done unstarred", "done", false);
    seedTask(targetListId, "Delete done starred", "done", true);

    const openOther = seedTask(otherListId, "Other open", "open", false);
    const doneOther = seedTask(otherListId, "Other done", "done", true);

    const res = await request(app).delete(`/api/lists/${targetListId}/tasks/completed`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ deletedCount: 2 });

    const targetAfter = await request(app).get(`/api/lists/${targetListId}/tasks`);
    expect(targetAfter.status).toBe(200);
    expect(targetAfter.body.items.map((t: { id: string }) => t.id).sort()).toEqual(
      [openTarget, openStarredTarget].sort(),
    );

    const otherAfter = await request(app).get(`/api/lists/${otherListId}/tasks`);
    expect(otherAfter.status).toBe(200);
    expect(otherAfter.body.items.map((t: { id: string }) => t.id).sort()).toEqual(
      [openOther, doneOther].sort(),
    );
  });

  it("returns 200 with deletedCount 0 when target list has zero completed tasks", async () => {
    const emptyDoneListId = seedList("Open Only List");
    const openId = seedTask(emptyDoneListId, "Still open", "open", false);

    const res = await request(app).delete(`/api/lists/${emptyDoneListId}/tasks/completed`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ deletedCount: 0 });

    const after = await request(app).get(`/api/lists/${emptyDoneListId}/tasks`);
    expect(after.status).toBe(200);
    expect(after.body.items.map((t: { id: string }) => t.id)).toEqual([openId]);
  });

  it("returns 404 for an unknown listId and emits no audit log", async () => {
    const logSpy = vi.spyOn(console, "log");
    try {
      const res = await request(app).delete("/api/lists/unknown-list-id/tasks/completed");
      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: {
          code: "not_found",
          message: "List not found",
        },
      });

      const bulkAuditCalls = logSpy.mock.calls.filter((call) => {
        try {
          const parsed = JSON.parse(call[0]);
          return parsed.action === "tasks.delete_completed";
        } catch {
          return false;
        }
      });
      expect(bulkAuditCalls).toHaveLength(0);
    } finally {
      logSpy.mockRestore();
    }
  });

  it("emits one structured audit log with deletedCount and no task titles, preserving 2-arg audit callers", async () => {
    const auditListId = seedList("Audit List");
    const secretTitle1 = "Confidential Completed Alpha";
    const secretTitle2 = "Confidential Completed Beta";
    seedTask(auditListId, secretTitle1, "done", false);
    seedTask(auditListId, secretTitle2, "done", true);

    const logSpy = vi.spyOn(console, "log");
    try {
      // 2-arg caller via task creation keeps { ts, actor, action, entityId } without deletedCount
      const createRes = await request(app)
        .post(`/api/lists/${auditListId}/tasks`)
        .send({ title: "Regular Open Task" });
      expect(createRes.status).toBe(201);

      const createAudit = logSpy.mock.calls
        .map((c) => {
          try {
            return JSON.parse(c[0]);
          } catch {
            return null;
          }
        })
        .find((entry) => entry && entry.action === "task.create" && entry.entityId === createRes.body.id);
      expect(createAudit).toBeDefined();
      expect(Object.keys(createAudit).sort()).toEqual(["action", "actor", "entityId", "ts"]);
      expect("deletedCount" in createAudit).toBe(false);

      logSpy.mockClear();

      const delRes = await request(app).delete(`/api/lists/${auditListId}/tasks/completed`);
      expect(delRes.status).toBe(200);
      expect(delRes.body).toEqual({ deletedCount: 2 });

      const bulkCalls = logSpy.mock.calls.filter((call) => {
        try {
          const parsed = JSON.parse(call[0]);
          return parsed.action === "tasks.delete_completed";
        } catch {
          return false;
        }
      });
      expect(bulkCalls).toHaveLength(1);
      const rawLine = String(bulkCalls[0][0]);
      expect(rawLine).not.toContain(secretTitle1);
      expect(rawLine).not.toContain(secretTitle2);

      const parsed = JSON.parse(rawLine);
      expect(parsed).toMatchObject({
        actor: "local-user",
        action: "tasks.delete_completed",
        entityId: auditListId,
        deletedCount: 2,
      });
      expect(typeof parsed.ts).toBe("string");
    } finally {
      logSpy.mockRestore();
    }
  });

  it("uses composite index idx_tasks_listId_status for bulk-delete query plan", () => {
    const plan = db
      .prepare("EXPLAIN QUERY PLAN DELETE FROM tasks WHERE listId = ? AND status = 'done'")
      .all(listId) as { detail: string }[];
    expect(plan.some((row) => row.detail.includes("idx_tasks_listId_status"))).toBe(true);
  });

  it("preserves single-task DELETE /api/tasks/:id returning 204", async () => {
    const regressionListId = seedList("Single Delete Regression");
    const taskId = seedTask(regressionListId, "Single delete target", "done", false);

    const delRes = await request(app).delete(`/api/tasks/${taskId}`);
    expect(delRes.status).toBe(204);
  });

  it("deletes 500 completed tasks alongside open tasks in under 1000ms", async () => {
    const perfListId = seedList("Perf 500 List");
    const insertTask = db.prepare(
      `INSERT INTO tasks (id, listId, title, status, priority, dueDate, starred, createdAt, updatedAt, completedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    const seed = db.transaction(() => {
      const now = new Date().toISOString();
      for (let i = 0; i < 500; i++) {
        insertTask.run(
          randomUUID(),
          perfListId,
          `Completed task ${i}`,
          "done",
          i % 3 === 0 ? "high" : i % 3 === 1 ? "medium" : "low",
          null,
          i % 5 === 0 ? 1 : 0,
          now,
          now,
          now,
        );
      }
      for (let i = 0; i < 20; i++) {
        insertTask.run(
          randomUUID(),
          perfListId,
          `Open task ${i}`,
          "open",
          "medium",
          null,
          0,
          now,
          now,
          null,
        );
      }
    });
    seed();

    const start = performance.now();
    const res = await request(app).delete(`/api/lists/${perfListId}/tasks/completed`);
    const elapsedMs = performance.now() - start;

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ deletedCount: 500 });
    expect(elapsedMs).toBeLessThan(1000);

    const remaining = db
      .prepare("SELECT status FROM tasks WHERE listId = ?")
      .all(perfListId) as { status: string }[];
    expect(remaining).toHaveLength(20);
    expect(remaining.every((r) => r.status === "open")).toBe(true);
  });
});
