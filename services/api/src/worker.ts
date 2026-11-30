import { config } from './config/env.js';
import { logger } from './config/logger.js';
import { createDbClient } from './db/client.js';
import { runMigrations } from './db/migrate.js';
import { JobQueueService } from './jobs/queue.js';

async function startWorker(): Promise<void> {
  const db = createDbClient(config);
  await runMigrations(db);
  const jobs = new JobQueueService(db, config);
  await jobs.init();
  logger.info('FinCore background worker running', { redisMode: config.REDIS_MODE });

  const shutdown = async () => {
    await jobs.close();
    await db.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

startWorker().catch((err) => {
  logger.error('Worker startup failed', { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
