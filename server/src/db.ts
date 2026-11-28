import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

const DB_PATH = process.env.DB_PATH || path.join(__dirname, "..", "data", "tasklist.db");

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

const schema = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
db.exec(schema);

export function migrateSchema(): void {
  const columns = db.pragma("table_info(tasks)") as Array<{ name: string }>;
  const hasStarred = columns.some((col) => col.name === "starred");
  if (!hasStarred) {
    db.exec("ALTER TABLE tasks ADD COLUMN starred INTEGER NOT NULL DEFAULT 0 CHECK (starred IN (0, 1));");
  }
  db.exec("CREATE INDEX IF NOT EXISTS idx_tasks_list_starred_created ON tasks(listId, starred DESC, createdAt DESC);");
}

migrateSchema();

function seedDefaultList(): void {
  const existing = db.prepare("SELECT id FROM lists LIMIT 1").get();
  if (existing) return;
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare("INSERT INTO lists (id, name, createdAt, updatedAt) VALUES (?, ?, ?, ?)").run(
    id,
    "My Tasks",
    now,
    now,
  );
}

seedDefaultList();
