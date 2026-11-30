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

export function migrateListsSchema(): void {
  const table = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='lists'").get();
  if (table) {
    const tableCols = db.prepare("PRAGMA table_info(lists)").all() as { name: string }[];
    const hasStarred = tableCols.some((col) => col.name === "starred");
    if (!hasStarred) {
      db.prepare("ALTER TABLE lists ADD COLUMN starred INTEGER NOT NULL DEFAULT 0").run();
    }
  }
  db.prepare("CREATE INDEX IF NOT EXISTS idx_lists_starred_createdAt ON lists(starred DESC, createdAt ASC)").run();
}

migrateListsSchema();

function seedDefaultList(): void {
  const existing = db.prepare("SELECT id FROM lists LIMIT 1").get();
  if (existing) return;
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare("INSERT INTO lists (id, name, starred, createdAt, updatedAt) VALUES (?, ?, 0, ?, ?)").run(
    id,
    "My Tasks",
    now,
    now,
  );
}

seedDefaultList();
