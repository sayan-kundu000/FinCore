import crypto from 'node:crypto';
import { Queue, Worker, type Job } from 'bullmq';
import { Redis } from 'ioredis';
import type { DbClient } from '../db/types.js';
import type { AppConfig } from '../config/env.js';
import { logger } from '../config/logger.js';
import { metrics } from '../config/metrics.js';

export interface FinCoreJobPayload {
  jobType: 'RISK_RECHECK' | 'STATEMENT_ASYNC' | 'NOTIFICATION_RETRY';
  idempotencyKey: string;
  data: Record<string, unknown>;
  simulateError?: boolean;
}

export class JobQueueService {
  private queue?: Queue<FinCoreJobPayload>;
  private worker?: Worker<FinCoreJobPayload>;
  private redis?: Redis;
  private processedIdempotency = new Set<string>();

  constructor(private db: DbClient, private cfg: AppConfig) {}

  async init(): Promise<void> {
    if (this.cfg.REDIS_MODE === 'redis') {
      this.redis = new Redis(this.cfg.REDIS_URL, { maxRetriesPerRequest: null });
      this.queue = new Queue<FinCoreJobPayload>('fincore-jobs', {
        connection: this.redis,
        defaultJobOptions: {
          attempts: 3,
          backoff: { type: 'exponential', delay: 500 },
          removeOnComplete: 100,
        },
      });
      this.worker = new Worker<FinCoreJobPayload>(
        'fincore-jobs',
        async (job: Job<FinCoreJobPayload>) => this.processJob(job.data),
        { connection: this.redis }
      );
      this.worker.on('failed', async (job, err) => {
        if (job && job.attemptsMade >= (job.opts.attempts ?? 3)) {
          await this.recordFailedJob('fincore-jobs', job.data, err.message, job.attemptsMade);
        }
      });
    }
  }

  async enqueue(payload: FinCoreJobPayload): Promise<{ queued: boolean; mode: string; duplicateSkipped?: boolean }> {
    if (this.processedIdempotency.has(payload.idempotencyKey)) {
      return { queued: false, mode: this.cfg.REDIS_MODE, duplicateSkipped: true };
    }

    if (this.cfg.REDIS_MODE === 'redis' && this.queue) {
      await this.queue.add(payload.jobType, payload, { jobId: payload.idempotencyKey });
      return { queued: true, mode: 'redis' };
    }

    // Memory / Postgres-backed retry-safe fallback for zero-external-dependency local runs
    try {
      await this.processWithRetries(payload, 3);
      return { queued: true, mode: 'memory-postgres-dlq' };
    } catch (err) {
      await this.recordFailedJob(
        'fincore-jobs',
        payload,
        err instanceof Error ? err.message : String(err),
        3
      );
      return { queued: false, mode: 'memory-postgres-dlq' };
    }
  }

  private async processWithRetries(payload: FinCoreJobPayload, maxAttempts: number): Promise<void> {
    let lastErr: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        await this.processJob(payload);
        return;
      } catch (err) {
        lastErr = err;
        logger.warn('Background job attempt failed; retrying', {
          jobType: payload.jobType,
          idempotencyKey: payload.idempotencyKey,
          attempt,
        });
      }
    }
    throw lastErr;
  }

  private async processJob(payload: FinCoreJobPayload): Promise<void> {
    if (this.processedIdempotency.has(payload.idempotencyKey)) {
      return;
    }
    if (payload.simulateError) {
      throw new Error('Simulated background job transient failure');
    }
    this.processedIdempotency.add(payload.idempotencyKey);
    metrics.increment('jobs_completed');
    logger.info('Background job processed cleanly', {
      jobType: payload.jobType,
      idempotencyKey: payload.idempotencyKey,
    });
  }

  async recordFailedJob(
    queueName: string,
    payload: FinCoreJobPayload,
    errorMessage: string,
    attempts: number
  ): Promise<string> {
    const id = crypto.randomUUID();
    await this.db.query(
      `INSERT INTO failed_jobs (id, queue_name, job_name, idempotency_key, payload, error_message, attempts, status)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, 'FAILED')`,
      [id, queueName, payload.jobType, payload.idempotencyKey, JSON.stringify(payload), errorMessage, attempts]
    );
    metrics.increment('jobs_dead_lettered');
    return id;
  }

  async retryFailedJob(failedJobId: string): Promise<{ resolved: boolean }> {
    const res = await this.db.query<{ id: string; payload: FinCoreJobPayload; status: string }>(
      `SELECT id, payload, status FROM failed_jobs WHERE id = $1`,
      [failedJobId]
    );
    const row = res.rows[0];
    if (!row) throw new Error('Failed job not found');
    const cleanPayload: FinCoreJobPayload = { ...row.payload, simulateError: false };
    await this.processJob(cleanPayload);
    await this.db.query(
      `UPDATE failed_jobs SET status = 'RESOLVED', attempts = attempts + 1, updated_at = NOW() WHERE id = $1`,
      [failedJobId]
    );
    return { resolved: true };
  }

  async close(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
    await this.redis?.quit();
  }
}
