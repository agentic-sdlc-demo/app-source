import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Express } from "express";
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";

let app: Express;
let listId: string;

beforeAll(async () => {
  process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), "tasklist-compression-")), "test.db");
  const mod = await import("../src/app");
  app = mod.createApp();
  const res = await request(app).get("/api/lists");
  listId = res.body.items[0].id;
});

describe("response compression", () => {
  it("compresses JSON response with gzip when Accept-Encoding: gzip is sent", async () => {
    for (let i = 0; i < 15; i++) {
      await request(app)
        .post(`/api/lists/${listId}/tasks`)
        .send({ title: `Compression test task payload item #${i} with additional padding content` });
    }

    const res = await request(app)
      .get(`/api/lists/${listId}/tasks`)
      .set("Accept-Encoding", "gzip");

    expect(res.status).toBe(200);
    expect(res.headers["content-encoding"]).toBe("gzip");
    expect(res.headers["content-type"]).toMatch(/application\/json/);
    expect(Array.isArray(res.body.items)).toBe(true);
    expect(res.body.items.length).toBeGreaterThanOrEqual(15);
  });
});
