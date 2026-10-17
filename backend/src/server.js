import 'dotenv/config';
import { app } from './app.js';
import { initializeDatabase, pool } from './db.js';

const port = Number(process.env.PORT || 3001);
if (!process.env.DATABASE_URL) {
  console.error('Missing DATABASE_URL: copy .env.example to .env and configure PostgreSQL.');
  process.exit(1);
}

try {
  await initializeDatabase();
  const server = app.listen(port, () => console.log(`API ready at http://localhost:${port}`));
  const shutdown = () => server.close(() => pool.end().then(() => process.exit(0)));
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
} catch (error) {
  console.error('Could not connect to PostgreSQL:', error.message);
  await pool.end();
  process.exit(1);
}
