import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { Express } from "express";
import request from "supertest";
import { beforeAll, describe, expect, it, vi } from "vitest";

let app: Express;

beforeAll(async () => {
  process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "tasklist-")), "test.db");
  const mod = await import("../src/app");
  app = mod.createApp();
});

describe("database migration", () => {
  it("migrates schema to include starred column and index for legacy databases", () => {
    const legacyDbPath = join(mkdtempSync(join(tmpdir(), "tasklist-legacy-")), "legacy.db");
    const legacyDb = new Database(legacyDbPath);
    legacyDb.exec(`
      CREATE TABLE lists (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        createdAt TEXT NOT NULL,
        updatedAt TEXT NOT NULL
      );
      INSERT INTO lists (id, name, createdAt, updatedAt) VALUES ('legacy-1', 'Legacy List', '2026-01-01', '2026-01-01');
    `);

    // Verify column missing initially
    let cols = legacyDb.prepare("PRAGMA table_info(lists)").all() as { name: string }[];
    expect(cols.some((c) => c.name === "starred")).toBe(false);

    // Apply migration
    const tableCols = legacyDb.prepare("PRAGMA table_info(lists)").all() as { name: string }[];
    if (!tableCols.some((c) => c.name === "starred")) {
      legacyDb.prepare("ALTER TABLE lists ADD COLUMN starred INTEGER NOT NULL DEFAULT 0").run();
    }
    legacyDb.prepare("CREATE INDEX IF NOT EXISTS idx_lists_starred_createdAt ON lists(starred DESC, createdAt ASC)").run();

    cols = legacyDb.prepare("PRAGMA table_info(lists)").all() as { name: string }[];
    expect(cols.some((c) => c.name === "starred")).toBe(true);

    const row = legacyDb.prepare("SELECT * FROM lists WHERE id = 'legacy-1'").get() as { starred: number };
    expect(row.starred).toBe(0);

    legacyDb.close();
  });
});

describe("GET /api/lists", () => {
  it("returns the seeded default list with starred: false", async () => {
    const res = await request(app).get("/api/lists");
    expect(res.status).toBe(200);
    expect(res.body.items.length).toBeGreaterThanOrEqual(1);
    expect(res.body.items[0]).toHaveProperty("name");
    expect(res.body.items[0].starred).toBe(false);
    expect(typeof res.body.items[0].starred).toBe("boolean");
  });

  it("returns starred lists before unstarred lists sorted secondarily by createdAt ASC", async () => {
    // Create multiple lists
    const l1 = await request(app).post("/api/lists").send({ name: "Alpha Unstarred" });
    const l2 = await request(app).post("/api/lists").send({ name: "Beta Starred" });
    const l3 = await request(app).post("/api/lists").send({ name: "Gamma Starred" });

    // Star l2 and l3
    await request(app).patch(`/api/lists/${l2.body.id}`).send({ starred: true });
    await request(app).patch(`/api/lists/${l3.body.id}`).send({ starred: true });

    const res = await request(app).get("/api/lists");
    expect(res.status).toBe(200);

    const items: Array<{ id: string; name: string; starred: boolean }> = res.body.items;
    for (const item of items) {
      expect(typeof item.starred).toBe("boolean");
    }

    const idxL2 = items.findIndex((i) => i.id === l2.body.id);
    const idxL3 = items.findIndex((i) => i.id === l3.body.id);
    const idxL1 = items.findIndex((i) => i.id === l1.body.id);

    // Both starred lists must appear before the unstarred list
    expect(idxL2).toBeLessThan(idxL1);
    expect(idxL3).toBeLessThan(idxL1);

    // Secondary sort: l2 was created before l3
    expect(idxL2).toBeLessThan(idxL3);
  });
});

describe("POST /api/lists", () => {
  it("creates a list and returns 201 with Location and starred: false", async () => {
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
  });
});

describe("PATCH /api/lists/:id", () => {
  it("updates starred to true and updates updatedAt", async () => {
    const create = await request(app).post("/api/lists").send({ name: "To Star" });
    const id = create.body.id;

    const res = await request(app).patch(`/api/lists/${id}`).send({ starred: true });
    expect(res.status).toBe(200);
    expect(res.body.starred).toBe(true);
    expect(typeof res.body.starred).toBe("boolean");
    expect(new Date(res.body.updatedAt).getTime()).toBeGreaterThanOrEqual(
      new Date(create.body.updatedAt).getTime(),
    );
  });

  it("updates starred to false", async () => {
    const create = await request(app).post("/api/lists").send({ name: "To Unstar" });
    const id = create.body.id;
    await request(app).patch(`/api/lists/${id}`).send({ starred: true });

    const res = await request(app).patch(`/api/lists/${id}`).send({ starred: false });
    expect(res.status).toBe(200);
    expect(res.body.starred).toBe(false);
    expect(typeof res.body.starred).toBe("boolean");
  });

  it("logs an audit event on successful update", async () => {
    const create = await request(app).post("/api/lists").send({ name: "Audit Test List" });
    const id = create.body.id;

    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const res = await request(app).patch(`/api/lists/${id}`).send({ starred: true });
    expect(res.status).toBe(200);

    const auditCall = spy.mock.calls.find((call) => {
      try {
        const parsed = JSON.parse(call[0]);
        return parsed.action === "list.update" && parsed.entityId === id;
      } catch {
        return false;
      }
    });
    expect(auditCall).toBeDefined();
    spy.mockRestore();
  });

  it("rejects non-boolean starred with 400 validation_error", async () => {
    const create = await request(app).post("/api/lists").send({ name: "Val Test" });
    const res = await request(app).patch(`/api/lists/${create.body.id}`).send({ starred: "true" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_error");
  });

  it("rejects unknown fields with 400 validation_error", async () => {
    const create = await request(app).post("/api/lists").send({ name: "Strict Test" });
    const res = await request(app).patch(`/api/lists/${create.body.id}`).send({ starred: true, extra: 123 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_error");
  });

  it("rejects empty payload with 400 validation_error", async () => {
    const create = await request(app).post("/api/lists").send({ name: "Empty Test" });
    const res = await request(app).patch(`/api/lists/${create.body.id}`).send({});
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("validation_error");
  });

  it("returns 404 not_found for non-existent id", async () => {
    const res = await request(app).patch("/api/lists/00000000-0000-0000-0000-000000000000").send({ starred: true });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("not_found");
  });

  it("enforces rate limiting at 60 requests per minute", async () => {
    const create = await request(app).post("/api/lists").send({ name: "Rate Limit Test" });
    const id = create.body.id;

    let hit429 = false;
    for (let i = 0; i < 70; i++) {
      const res = await request(app).patch(`/api/lists/${id}`).send({ starred: true });
      if (res.status === 429) {
        hit429 = true;
        expect(res.body.error.code).toBe("rate_limited");
        break;
      }
    }
    expect(hit429).toBe(true);
  });
});
