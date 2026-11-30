import crypto from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { DbClient } from '../../db/types.js';
import { TransfersService } from '../transfers/transfers.service.js';
import { AuditService } from '../audit/audit.service.js';
import { NotificationService } from '../notifications/notifications.service.js';
import { sendSuccess } from '../../middleware/errorHandler.js';
import { ForbiddenError, NotFoundError, UnprocessableError } from '../../utils/errors.js';
import { formatMoneyFixed4, parseMoney } from '../../utils/money.js';
import type { UserRole } from '../../middleware/auth.js';

const CreateDisputeSchema = z.object({
  transactionId: z.string().uuid(),
  reasonCode: z.enum(['UNAUTHORIZED', 'DUPLICATE_CHARGE', 'AMOUNT_MISMATCH', 'SERVICE_NOT_RECEIVED', 'OTHER']),
  description: z.string().min(8).max(500),
});

const ResolveDisputeSchema = z.object({
  status: z.enum(['UNDER_REVIEW', 'RESOLVED_REFUNDED', 'REJECTED']),
  resolutionNotes: z.string().min(4).max(500),
});

const CreateRefundSchema = z.object({
  transactionId: z.string().uuid(),
  reason: z.string().min(4).max(300),
});

export function createDisputesRouter(
  db: DbClient,
  transfersService: TransfersService,
  audit: AuditService,
  notifications: NotificationService,
  authenticate: RequestHandler,
  requireRole: (...roles: UserRole[]) => RequestHandler,
  requireRecentReauth: RequestHandler
): Router {
  const router = Router();

  router.get('/disputes', authenticate, async (req, res, next) => {
    try {
      const isStaff = req.auth!.role !== 'customer';
      const rows = isStaff
        ? await db.query(
            `SELECT d.*, t.reference_code, u.email AS customer_email
             FROM disputes d
             JOIN transactions t ON t.id = d.transaction_id
             JOIN users u ON u.id = d.user_id
             ORDER BY d.created_at DESC LIMIT 50`
          )
        : await db.query(
            `SELECT d.*, t.reference_code
             FROM disputes d
             JOIN transactions t ON t.id = d.transaction_id
             WHERE d.user_id = $1
             ORDER BY d.created_at DESC LIMIT 50`,
            [req.auth!.userId]
          );
      sendSuccess(req, res, { disputes: rows.rows });
    } catch (err) {
      next(err);
    }
  });

  router.post('/disputes', authenticate, async (req, res, next) => {
    try {
      const body = CreateDisputeSchema.parse(req.body);
      const txRes = await db.query<{
        id: string;
        initiated_by: string | null;
        amount: string;
        status: string;
        source_user: string | null;
      }>(
        `SELECT t.id, t.initiated_by, t.amount::text, t.status, sa.user_id AS source_user
         FROM transactions t
         LEFT JOIN accounts sa ON sa.id = t.source_account_id
         WHERE t.id = $1`,
        [body.transactionId]
      );
      const txRow = txRes.rows[0];
      if (!txRow) throw new NotFoundError('Transaction not found');
      if (
        req.auth!.role === 'customer' &&
        txRow.initiated_by !== req.auth!.userId &&
        txRow.source_user !== req.auth!.userId
      ) {
        throw new ForbiddenError('Cannot dispute another customer transaction');
      }
      if (txRow.status !== 'SETTLED') {
        throw new UnprocessableError('ERR_DISPUTE_INVALID_TX', 'Only settled transactions can be disputed');
      }

      const id = crypto.randomUUID();
      const inserted = await db.query(
        `INSERT INTO disputes (id, transaction_id, user_id, reason_code, description, amount, status)
         VALUES ($1, $2, $3, $4, $5, $6::numeric, 'OPEN')
         RETURNING *`,
        [id, body.transactionId, req.auth!.userId, body.reasonCode, body.description.trim(), formatMoneyFixed4(parseMoney(txRow.amount))]
      );

      await audit.record({
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'DISPUTE_CREATED',
        resourceType: 'dispute',
        resourceId: id,
        requestId: req.requestId,
        ipAddress: req.ip,
        outcome: 'SUCCESS',
        details: { transactionId: body.transactionId, reasonCode: body.reasonCode },
      });

      sendSuccess(req, res, { dispute: inserted.rows[0] }, 201);
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    '/disputes/:id/resolve',
    authenticate,
    requireRole('support_agent', 'operations_analyst', 'finance_admin', 'platform_admin'),
    async (req, res, next) => {
      try {
        const body = ResolveDisputeSchema.parse(req.body);
        const dRes = await db.query<{
          id: string;
          transaction_id: string;
          user_id: string;
          amount: string;
          status: string;
        }>('SELECT * FROM disputes WHERE id = $1', [req.params.id]);
        const dispute = dRes.rows[0];
        if (!dispute) throw new NotFoundError('Dispute not found');
        if (dispute.status === 'RESOLVED_REFUNDED' || dispute.status === 'REJECTED') {
          throw new UnprocessableError('ERR_DISPUTE_ALREADY_CLOSED', 'Dispute is already finalized');
        }

        let refundTxId: string | null = null;
        if (body.status === 'RESOLVED_REFUNDED') {
          const rev = await transfersService.reverseTransaction({
            transactionId: dispute.transaction_id,
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.role,
            reason: `Dispute ${dispute.id} resolved with refund: ${body.resolutionNotes}`,
            requestId: req.requestId,
            ipAddress: req.ip,
          });
          refundTxId = rev.reversalTransactionId;

          await db.query(
            `INSERT INTO refunds (id, original_transaction_id, refund_transaction_id, amount, reason, status, requested_by)
             VALUES ($1, $2, $3, $4::numeric, $5, 'COMPLETED', $6)`,
            [crypto.randomUUID(), dispute.transaction_id, refundTxId, dispute.amount, body.resolutionNotes, req.auth!.userId]
          );
        }

        const upd = await db.query(
          `UPDATE disputes
           SET status = $1, assigned_to = $2, resolution_notes = $3, refund_transaction_id = COALESCE($4, refund_transaction_id), updated_at = NOW()
           WHERE id = $5 RETURNING *`,
          [body.status, req.auth!.userId, body.resolutionNotes.trim(), refundTxId, dispute.id]
        );

        await notifications.sendSandbox({
          userId: dispute.user_id,
          channel: 'EMAIL_SANDBOX',
          recipient: `customer-${dispute.user_id}@fincore.sim`,
          subject: `FinCore Dispute Update: ${body.status}`,
          body: `Your dispute ${dispute.id} has been updated to ${body.status}. Notes: ${body.resolutionNotes}`,
        });

        await audit.record({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'DISPUTE_UPDATED',
          resourceType: 'dispute',
          resourceId: dispute.id,
          requestId: req.requestId,
          ipAddress: req.ip,
          outcome: 'SUCCESS',
          details: { status: body.status, refundTxId },
        });

        sendSuccess(req, res, { dispute: upd.rows[0] });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/refunds',
    authenticate,
    requireRole('finance_admin', 'platform_admin', 'operations_analyst'),
    requireRecentReauth,
    async (req, res, next) => {
      try {
        const body = CreateRefundSchema.parse(req.body);
        const rev = await transfersService.reverseTransaction({
          transactionId: body.transactionId,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          reason: body.reason,
          requestId: req.requestId,
          ipAddress: req.ip,
        });

        const refundId = crypto.randomUUID();
        await db.query(
          `INSERT INTO refunds (id, original_transaction_id, refund_transaction_id, amount, reason, status, requested_by)
           VALUES ($1, $2, $3, $4::numeric, $5, 'COMPLETED', $6)`,
          [refundId, body.transactionId, rev.reversalTransactionId, formatMoneyFixed4(parseMoney(rev.refundedAmount)), body.reason, req.auth!.userId]
        );

        sendSuccess(req, res, { refundId, ...rev }, 201);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
