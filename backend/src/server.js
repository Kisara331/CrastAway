import "dotenv/config";
import { createPlanningProvider } from "./planning.js";
import { createApp } from "./app.js";
import { createUserVerifier } from "./auth.js";
import { createStudyAssistant } from "./assistant.js";
import { initializeDatabase, pool } from "./db.js";

const port = Number(process.env.PORT || 3001);
if (!process.env.DATABASE_URL) {
  console.error(
    "Missing DATABASE_URL: copy .env.example to .env and configure PostgreSQL.",
  );
  process.exit(1);
}

try {
  const verifyUser = createUserVerifier({
    url: process.env.SUPABASE_URL,
    key: process.env.SUPABASE_PUBLISHABLE_KEY,
  });
  const assistant = createStudyAssistant({
    key: process.env.OPENAI_API_KEY,
    model: process.env.OPENAI_MODEL,
  });
  const calendarEnabled = process.env.CALENDAR_ENABLED === "true";
  const classesEnabled = process.env.CLASSES_ENABLED === "true";
  await initializeDatabase(pool, { calendarEnabled, classesEnabled });
  const app = createApp({
    db: pool,
    calendarEnabled,
    classesEnabled,
    verifyUser,
    assistant,
    planningProvider: createPlanningProvider({
      key: process.env.OPENAI_API_KEY,
      model: process.env.OPENAI_MODEL,
    }),
    origins: process.env.CORS_ORIGIN,
  });
  const server = app.listen(port, () =>
    console.log(`API ready at http://localhost:${port}`),
  );
  const shutdown = () =>
    server.close(() => pool.end().then(() => process.exit(0)));
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
} catch (error) {
  console.error(
    "Could not start API. Check database and Supabase configuration.",
    error.code || error.name,
  );
  await pool.end();
  process.exit(1);
}
