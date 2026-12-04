import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

const DB_PATH = process.env.DB_PATH || path.join(__dirname, "..", "data", "tasklist.db");

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

export function migrateSchema(database: Database.Database = db): void {
  const listColumns = database.prepare("PRAGMA table_info(lists)").all() as { name: string }[];
  if (listColumns.length > 0 && !listColumns.some((col) => col.name === "starred")) {
    database.exec("ALTER TABLE lists ADD COLUMN starred INTEGER NOT NULL DEFAULT 0 CHECK (starred IN (0, 1));");
    database.exec("CREATE INDEX IF NOT EXISTS idx_lists_starred_createdAt ON lists(starred, createdAt);");
  }

  const columns = database.prepare("PRAGMA table_info(tasks)").all() as { name: string }[];
  if (columns.length > 0 && !columns.some((col) => col.name === "starred")) {
    database.exec("ALTER TABLE tasks ADD COLUMN starred INTEGER NOT NULL DEFAULT 0 CHECK (starred IN (0, 1));");
  }
}

migrateSchema();

const schema = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
db.exec(schema);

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
