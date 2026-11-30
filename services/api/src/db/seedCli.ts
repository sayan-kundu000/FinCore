import { config } from '../config/env.js';
import { createDbClient } from './client.js';
import { runMigrations } from './migrate.js';
import { seedDatabase } from './seed.js';

async function main() {
  const db = createDbClient(config);
  await runMigrations(db);
  await seedDatabase(db);
  await db.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
