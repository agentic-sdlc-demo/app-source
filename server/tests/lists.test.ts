import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { Express } from "express";
import request from "supertest";
import { beforeAll, describe, expect, it, vi } from "vitest";

let app: Express;
let dbPath: string;

beforeAll(async () => {
  dbPath = join(mkdtempSync(join(tmpdir(), "tasklist-")), "test.db");
  process.env.DB_PATH = dbPath;
  const mod = await import("../src/app");
  app = mod.createApp();
});

describe("Database schema and migration (TAS-25)", () => {
  it("creates lists table with starred column defaulting to 0", () => {
    const rawDb = new Database(dbPath);
    const cols = rawDb.prepare("PRAGMA table_info(lists)").all() as {
      name: string;
      type: string;
      dflt_value: string | number | null;
      notnull: number;
    }[];
    const starredCol = cols.find((c) => c.name === "starred");
    expect(starredCol).toBeDefined();
    expect(starredCol?.notnull).toBe(1);
    expect(String(starredCol?.dflt_value)).toBe("0");

    const indices = rawDb.prepare("PRAGMA index_list(lists)").all() as { name: string }[];
    const hasIndex = indices.some((idx) => idx.name === "idx_lists_starred_createdAt");
    expect(hasIndex).toBe(true);
    rawDb.close();
  });
});

describe("GET /api/lists", () => {
  it("returns the seeded default list with boolean starred: false", async () => {
    const res = await request(app).get("/api/lists");
    expect(res.status).toBe(200);
    expect(res.body.items.length).toBeGreaterThanOrEqual(1);
    expect(res.body.items[0]).toHaveProperty("name");
    expect(res.body.items[0].starred).toBe(false);
    expect(typeof res.body.items[0].starred).toBe("boolean");
  });

  it("prioritizes starred lists before unstarred lists, ordered secondarily by createdAt ASC (TAS-27)", async () => {
    // Create 3 lists: A, B, C
    const resA = await request(app).post("/api/lists").send({ name: "List A" });
    const resB = await request(app).post("/api/lists").send({ name: "List B" });
    const resC = await request(app).post("/api/lists").send({ name: "List C" });

    // Star List B
    await request(app).patch(`/api/lists/${resB.body.id}`).send({ starred: true });

    const getRes = await request(app).get("/api/lists");
    expect(getRes.status).toBe(200);
    const items = getRes.body.items;

    // List B must appear before List A and List C
    const indexB = items.findIndex((i: { id: string }) => i.id === resB.body.id);
    const indexA = items.findIndex((i: { id: string }) => i.id === resA.body.id);
    const indexC = items.findIndex((i: { id: string }) => i.id === resC.body.id);

    expect(indexB).toBeLessThan(indexA);
    expect(indexB).toBeLessThan(indexC);
    expect(indexA).toBeLessThan(indexC); // createdAt ASC for unstarred

    // Star List C as well
    await request(app).patch(`/api/lists/${resC.body.id}`).send({ starred: true });
    const getRes2 = await request(app).get("/api/lists");
    const items2 = getRes2.body.items;
    const indexB2 = items2.findIndex((i: { id: string }) => i.id === resB.body.id);
    const indexC2 = items2.findIndex((i: { id: string }) => i.id === resC.body.id);

    // Both B and C are starred; B was created before C, so B appears before C
    expect(indexB2).toBeLessThan(indexC2);
  });
});

describe("POST /api/lists", () => {
  it("creates a list with starred: false and returns 201 with Location (TAS-27)", async () => {
    const res = await request(app).post("/api/lists").send({ name: "Groceries" });
    expect(res.status).toBe(201);
    expect(res.headers.location).toMatch(/^\/api\/lists\//);
    expect(res.body.name).toBe("Groceries");
    expect(res.body.starred).toBe(false);
    expect(typeof res.body.starred).toBe("boolean");
  });

  it("rejects an empty name", async () => {
    const res = await request(app).post("/api/lists").send({ name: "" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_error");
  });

  it("rejects unknown fields", async () => {
    const res = await request(app).post("/api/lists").send({ name: "X", extra: "nope" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_error");
  });
});

describe("PATCH /api/lists/:id (TAS-26)", () => {
  it("updates starred status, updates updatedAt, and logs audit event", async () => {
    const createRes = await request(app).post("/api/lists").send({ name: "Audit & Star Test" });
    const listId = createRes.body.id;
    const initialUpdatedAt = createRes.body.updatedAt;

    const spy = vi.spyOn(console, "log");

    const patchRes = await request(app).patch(`/api/lists/${listId}`).send({ starred: true });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.id).toBe(listId);
    expect(patchRes.body.starred).toBe(true);
    expect(typeof patchRes.body.starred).toBe("boolean");
    expect(patchRes.body.updatedAt >= initialUpdatedAt).toBe(true);

    // Verify audit log
    expect(spy).toHaveBeenCalled();
    const auditCall = spy.mock.calls.find((call) => {
      try {
        const parsed = JSON.parse(call[0]);
        return parsed.action === "list.update" && parsed.entityId === listId;
      } catch {
        return false;
      }
    });
    expect(auditCall).toBeDefined();

    // Toggle back to false
    const patchRes2 = await request(app).patch(`/api/lists/${listId}`).send({ starred: false });
    expect(patchRes2.status).toBe(200);
    expect(patchRes2.body.starred).toBe(false);

    spy.mockRestore();
  });

  it("rejects non-boolean starred payload with 400 validation_error", async () => {
    const createRes = await request(app).post("/api/lists").send({ name: "Validation Test" });
    const listId = createRes.body.id;

    const strRes = await request(app).patch(`/api/lists/${listId}`).send({ starred: "true" });
    expect(strRes.status).toBe(400);
    expect(strRes.body.error.code).toBe("validation_error");

    const numRes = await request(app).patch(`/api/lists/${listId}`).send({ starred: 1 });
    expect(numRes.status).toBe(400);
    expect(numRes.body.error.code).toBe("validation_error");
  });

  it("rejects unknown fields with 400 validation_error", async () => {
    const createRes = await request(app).post("/api/lists").send({ name: "Extra Fields Test" });
    const listId = createRes.body.id;

    const res = await request(app).patch(`/api/lists/${listId}`).send({ starred: true, extra: "disallowed" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_error");
  });

  it("returns 404 not_found for non-existent list ID", async () => {
    const res = await request(app).patch("/api/lists/00000000-0000-0000-0000-000000000000").send({ starred: true });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("not_found");
  });

  it("enforces rate limit of 60 mutations per minute", async () => {
    const createRes = await request(app).post("/api/lists").send({ name: "Rate Limit Target" });
    const listId = createRes.body.id;

    let rateLimitedRes;
    for (let i = 0; i < 65; i++) {
      const res = await request(app).patch(`/api/lists/${listId}`).send({ starred: true });
      if (res.status === 429) {
        rateLimitedRes = res;
        break;
      }
    }
    expect(rateLimitedRes?.status).toBe(429);
    expect(rateLimitedRes?.body.error.code).toBe("rate_limited");
  });
});
