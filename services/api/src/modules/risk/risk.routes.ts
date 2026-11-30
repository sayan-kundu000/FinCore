import crypto from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { DbClient } from '../../db/types.js';
import type { AppConfig } from '../../config/env.js';
import { AuditService } from '../audit/audit.service.js';
import { sendSuccess } from '../../middleware/errorHandler.js';
import { NotFoundError, ServiceUnavailableError } from '../../utils/errors.js';
import type { UserRole } from '../../middleware/auth.js';

const UpdateAlertSchema = z.object({
  status: z.enum(['OPEN', 'INVESTIGATING', 'DISMISSED', 'ESCALATED']),
  reviewNotes: z.string().min(3).max(500),
});

export function createRiskRouter(
  db: DbClient,
  cfg: AppConfig,
  audit: AuditService,
  authenticate: RequestHandler,
  requireRole: (...roles: UserRole[]) => RequestHandler
): Router {
  const router = Router();
  const analystsOnly = requireRole('operations_analyst', 'finance_admin', 'platform_admin');

  router.get('/alerts', authenticate, analystsOnly, async (req, res, next) => {
    try {
      const rows = await db.query(
        `SELECT ra.*, u.email AS customer_email, t.reference_code, t.amount::text AS tx_amount
         FROM risk_alerts ra
         LEFT JOIN users u ON u.id = ra.user_id
         LEFT JOIN transactions t ON t.id = ra.transaction_id
         ORDER BY ra.created_at DESC LIMIT 50`
      );
      sendSuccess(req, res, {
        disclaimer: 'Risk scores provide operational decision support only and do not constitute proof of fraud.',
        alerts: rows.rows,
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/alerts/:id', authenticate, analystsOnly, async (req, res, next) => {
    try {
      const body = UpdateAlertSchema.parse(req.body);
      const alertId = String(req.params.id);
      const upd = await db.query(
        `UPDATE risk_alerts
         SET status = $1, reviewed_by = $2, review_notes = $3, updated_at = NOW()
         WHERE id = $4 RETURNING *`,
        [body.status, req.auth!.userId, body.reviewNotes.trim(), alertId]
      );
      if (!upd.rows[0]) throw new NotFoundError('Risk alert not found');

      await audit.record({
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'RISK_ALERT_REVIEWED',
        resourceType: 'risk_alert',
        resourceId: alertId,
        requestId: req.requestId,
        outcome: 'SUCCESS',
        details: { status: body.status },
      });

      sendSuccess(req, res, { alert: upd.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  router.post('/evaluate-portfolio', authenticate, analystsOnly, async (req, res, next) => {
    try {
      const txRes = await db.query<{
        id: string;
        initiated_by: string;
        amount: string;
        created_at: string;
      }>(
        `SELECT id, initiated_by, amount::text, created_at
         FROM transactions WHERE initiated_by IS NOT NULL ORDER BY created_at DESC LIMIT 100`
      );

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), cfg.ANALYTICS_TIMEOUT_MS);
      let resp: Response;
      try {
        resp = await fetch(`${cfg.ANALYTICS_SERVICE_URL}/api/v1/risk/portfolio-report`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Internal-Token': cfg.ANALYTICS_INTERNAL_TOKEN,
          },
          body: JSON.stringify({
            transactions: txRes.rows.map((r) => ({
              transaction_id: r.id,
              user_id: r.initiated_by,
              amount: Number(r.amount).toFixed(2),
              timestamp: r.created_at,
            })),
          }),
          signal: controller.signal,
        });
      } catch {
        clearTimeout(timer);
        throw new ServiceUnavailableError('Python FastAPI risk analytics service is currently unreachable');
      }
      clearTimeout(timer);

      if (!resp.ok) {
        throw new ServiceUnavailableError('FastAPI analytics returned an error status');
      }
      const report = (await resp.json()) as Record<string, unknown>;
      sendSuccess(req, res, report);
    } catch (err) {
      next(err);
    }
  });

  router.post('/simulate-velocity-alert', authenticate, analystsOnly, async (req, res, next) => {
    try {
      const id = crypto.randomUUID();
      const userRes = await db.query<{ id: string }>(`SELECT id FROM users WHERE role = 'customer' LIMIT 1`);
      const targetUserId = userRes.rows[0]?.id ?? req.auth!.userId;
      const inserted = await db.query(
        `INSERT INTO risk_alerts (id, user_id, risk_score, severity, rule_codes, explanation, status)
         VALUES ($1, $2, 82.50, 'HIGH', '["HIGH_VELOCITY_1H","STRUCTURING_THRESHOLD"]'::jsonb, 'Simulated rapid burst of 8 transfers within 12 minutes totaling $9,450.00.', 'OPEN')
         RETURNING *`,
        [id, targetUserId]
      );
      sendSuccess(req, res, { alert: inserted.rows[0] }, 201);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
