import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { db } from "../db";
import { audit } from "../middleware/audit";
import { AppError } from "../middleware/errors";
import { rateLimit } from "../middleware/rateLimit";
import { validateBody } from "../middleware/validate";

export const listsRouter = Router();

export interface ListRow {
  id: string;
  name: string;
  starred: number;
  createdAt: string;
  updatedAt: string;
}

export interface SerializedList {
  id: string;
  name: string;
  starred: boolean;
  createdAt: string;
  updatedAt: string;
}

export function serializeList(row: ListRow): SerializedList {
  return {
    ...row,
    starred: Boolean(row.starred),
  };
}

const createListSchema = z.object({ name: z.string().trim().min(1).max(100) }).strict();

const patchListSchema = z.object({ starred: z.boolean() }).strict();

listsRouter.get("/lists", (req, res) => {
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
  const offset = Math.max(0, Number(req.query.offset) || 0);
  const total = (db.prepare("SELECT COUNT(*) as c FROM lists").get() as { c: number }).c;
  const rows = db
    .prepare("SELECT * FROM lists ORDER BY starred DESC, createdAt ASC LIMIT ? OFFSET ?")
    .all(limit, offset) as ListRow[];
  const items = rows.map(serializeList);
  res.json({ items, total });
});

listsRouter.post("/lists", rateLimit, validateBody(createListSchema), (req, res) => {
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare("INSERT INTO lists (id, name, starred, createdAt, updatedAt) VALUES (?, ?, 0, ?, ?)").run(
    id,
    req.body.name,
    now,
    now,
  );
  audit("list.create", id);
  const created: SerializedList = {
    id,
    name: req.body.name,
    starred: false,
    createdAt: now,
    updatedAt: now,
  };
  res.status(201).location(`/api/lists/${id}`).json(created);
});

listsRouter.patch("/lists/:id", rateLimit, validateBody(patchListSchema), (req, res) => {
  const list = db.prepare("SELECT * FROM lists WHERE id = ?").get(req.params.id) as ListRow | undefined;
  if (!list) {
    throw new AppError(404, "not_found", "List not found");
  }
  const now = new Date().toISOString();
  const starredInt = req.body.starred ? 1 : 0;
  db.prepare("UPDATE lists SET starred = ?, updatedAt = ? WHERE id = ?").run(starredInt, now, req.params.id);
  audit("list.update", req.params.id);
  const updated = db.prepare("SELECT * FROM lists WHERE id = ?").get(req.params.id) as ListRow;
  res.json(serializeList(updated));
});
