import { config } from './config/env.js';
import { logger } from './config/logger.js';
import { createDbClient } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { seedDatabase } from './db/seed.js';
import { createApp } from './app.js';

async function start(): Promise<void> {
  const db = createDbClient(config);
  await runMigrations(db);
  await seedDatabase(db);

  const { app, jobs } = createApp(db, config);
  await jobs.init();

  const server = app.listen(config.API_PORT, () => {
    logger.info('FinCore Express API started', {
      port: config.API_PORT,
      environment: config.APP_ENV,
      dbDriver: db.driver,
    });
  });

  const shutdown = async (signal: string) => {
    logger.info('Graceful shutdown initiated', { signal });
    server.close(async () => {
      await jobs.close();
      await db.close();
      logger.info('Graceful shutdown completed');
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

start().catch((err) => {
  logger.error('Failed to start FinCore API', { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
