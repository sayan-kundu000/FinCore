import { Router, type RequestHandler } from 'express';
import type { DbClient } from '../../db/types.js';
import { AuditService } from '../audit/audit.service.js';
import { NotificationService } from '../notifications/notifications.service.js';
import { JobQueueService } from '../../jobs/queue.js';
import { sendSuccess } from '../../middleware/errorHandler.js';
import type { UserRole } from '../../middleware/auth.js';

export function createOpsRouter(
  db: DbClient,
  audit: AuditService,
  notifications: NotificationService,
  jobs: JobQueueService,
  authenticate: RequestHandler,
  requireRole: (...roles: UserRole[]) => RequestHandler
): Router {
  const router = Router();

  router.get(
    '/audit-logs',
    authenticate,
    requireRole('support_agent', 'operations_analyst', 'finance_admin', 'platform_admin'),
    async (req, res, next) => {
      try {
        const limit = Math.min(Math.max(Number(req.query.limit ?? 40), 1), 100);
        const offset = Math.max(Number(req.query.offset ?? 0), 0);
        const result = await audit.list({
          actorUserId: typeof req.query.actorUserId === 'string' ? req.query.actorUserId : undefined,
          resourceType: typeof req.query.resourceType === 'string' ? req.query.resourceType : undefined,
          action: typeof req.query.action === 'string' ? req.query.action : undefined,
          limit,
          offset,
        });
        sendSuccess(req, res, { logs: result.items }, 200, {
          pagination: { total: result.total, limit, offset },
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/notifications', authenticate, async (req, res, next) => {
    try {
      const isStaff = req.auth!.role !== 'customer';
      const items = await notifications.listForUser(req.auth!.userId, isStaff, 40);
      sendSuccess(req, res, { notifications: items });
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/jobs/failed',
    authenticate,
    requireRole('operations_analyst', 'finance_admin', 'platform_admin'),
    async (req, res, next) => {
      try {
        const rows = await db.query(
          `SELECT * FROM failed_jobs ORDER BY created_at DESC LIMIT 50`
        );
        sendSuccess(req, res, { failedJobs: rows.rows });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/jobs/failed/:id/retry',
    authenticate,
    requireRole('operations_analyst', 'finance_admin', 'platform_admin'),
    async (req, res, next) => {
      try {
        const jobId = String(req.params.id);
        const result = await jobs.retryFailedJob(jobId);
        await audit.record({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'FAILED_JOB_RETRIED',
          resourceType: 'failed_job',
          resourceId: jobId,
          requestId: req.requestId,
          outcome: 'SUCCESS',
        });
        sendSuccess(req, res, result);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
