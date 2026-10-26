import pg from "pg";
import { readFile } from "node:fs/promises";

const { Pool } = pg;
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl:
    process.env.DATABASE_SSL === "true"
      ? { rejectUnauthorized: true }
      : undefined,
});

export async function initializeDatabase(
  db = pool,
  { calendarEnabled = false, classesEnabled = false } = {},
) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS assignments (
      id UUID PRIMARY KEY,
      title TEXT NOT NULL,
      course TEXT NOT NULL,
      due DATE NOT NULL,
      hours DOUBLE PRECISION NOT NULL CHECK (hours > 0 AND hours <= 1000),
      difficulty INTEGER NOT NULL CHECK (difficulty BETWEEN 1 AND 5),
      weight DOUBLE PRECISION NOT NULL CHECK (weight BETWEEN 0 AND 100),
      progress INTEGER NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.query(
    await readFile(
      new URL("../migrations/001_private_assignments.sql", import.meta.url),
      "utf8",
    ),
  );
  await db.query(
    await readFile(
      new URL("../migrations/002_planning.sql", import.meta.url),
      "utf8",
    ),
  );
  if (classesEnabled)
    await db.query(
      await readFile(
        new URL("../migrations/004_academics.sql", import.meta.url),
        "utf8",
      ),
    );
  if (calendarEnabled)
    await db.query(
      await readFile(
        new URL("../migrations/003_calendar.sql", import.meta.url),
        "utf8",
      ),
    );
}
