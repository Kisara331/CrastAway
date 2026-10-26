import { defaultPreferences } from "./calendar-model.js";
// A row lock serializes calendar changes per user, including acceptance from two tabs.
export async function transaction(db, userId, fn) {
  async function run(client) {
    await client.query(
      "INSERT INTO calendar_accounts(user_id,preferences) VALUES ($1,$2) ON CONFLICT DO NOTHING",
      [userId, JSON.stringify(defaultPreferences())],
    );
    await client.query(
      "SELECT user_id FROM calendar_accounts WHERE user_id=$1 FOR UPDATE",
      [userId],
    );
    return fn(client);
  }
  if (db.transaction) return db.transaction(run); // Disposable PGlite test adapter.
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await run(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
