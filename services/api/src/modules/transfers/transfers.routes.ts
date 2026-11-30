import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { DbClient } from '../../db/types.js';
import { TransfersService } from './transfers.service.js';
import { sendSuccess } from '../../middleware/errorHandler.js';
import { ForbiddenError, NotFoundError } from '../../utils/errors.js';
import type { UserRole } from '../../middleware/auth.js';

const CreateTransferSchema = z.object({
  sourceAccountId: z.string().uuid(),
  destinationAccountNumber: z.string().min(3).max(40).optional(),
  beneficiaryId: z.string().uuid().optional(),
  amount: z.union([z.string(), z.number()]).transform((v) => String(v)),
  currency: z.enum(['USD', 'EUR', 'GBP']).default('USD'),
  description: z.string().max(240).optional(),
  transactionPin: z.string().optional(),
  simulateSettlementFailure: z.boolean().optional(),
});

const ReverseSchema = z.object({
  reason: z.string().min(4).max(300),
});

export function createTransfersRouter(
  db: DbClient,
  transfersService: TransfersService,
  authenticate: RequestHandler,
  requireRole: (...roles: UserRole[]) => RequestHandler,
  requireRecentReauth: RequestHandler
): Router {
  const router = Router();

  router.post('/', authenticate, async (req, res, next) => {
    try {
      const body = CreateTransferSchema.parse(req.body);
      const idempotencyKey = req.header('idempotency-key') ?? '';
      const result = await transfersService.executeTransfer({
        userId: req.auth!.userId,
        userRole: req.auth!.role,
        userEmail: req.auth!.email,
        sourceAccountId: body.sourceAccountId,
        destinationAccountNumber: body.destinationAccountNumber,
        beneficiaryId: body.beneficiaryId,
        amount: body.amount,
        currency: body.currency,
        description: body.description,
        idempotencyKey,
        transactionPin: body.transactionPin,
        simulateSettlementFailure: body.simulateSettlementFailure,
        requestId: req.requestId,
        ipAddress: req.ip,
      });
      sendSuccess(req, res, result.payload, result.statusCode);
    } catch (err) {
      next(err);
    }
  });

  router.get('/', authenticate, async (req, res, next) => {
    try {
      const limit = Math.min(Math.max(Number(req.query.limit ?? 25), 1), 100);
      const offset = Math.max(Number(req.query.offset ?? 0), 0);
      const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined;
      const isStaff = req.auth!.role !== 'customer';

      const conditions: string[] = [];
      const values: unknown[] = [];
      let idx = 1;

      if (!isStaff) {
        conditions.push(
          `(t.initiated_by = $${idx} OR sa.user_id = $${idx} OR da.user_id = $${idx})`
        );
        values.push(req.auth!.userId);
        idx++;
      }
      if (status) {
        conditions.push(`t.status = $${idx++}`);
        values.push(status);
      }

      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const rowsRes = await db.query(
        `SELECT t.id, t.reference_code, t.type, t.status, t.source_account_id, sa.account_number AS source_account_number,
                t.destination_account_id, da.account_number AS destination_account_number,
                t.amount::text, t.fee_amount::text, t.currency, t.description, t.failure_reason,
                t.related_transaction_id, t.created_at, t.settled_at
         FROM transactions t
         LEFT JOIN accounts sa ON sa.id = t.source_account_id
         LEFT JOIN accounts da ON da.id = t.destination_account_id
         ${where}
         ORDER BY t.created_at DESC
         LIMIT $${idx++} OFFSET $${idx++}`,
        [...values, limit, offset]
      );

      sendSuccess(req, res, { transactions: rowsRes.rows }, 200, {
        pagination: { limit, offset, count: rowsRes.rows.length },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', authenticate, async (req, res, next) => {
    try {
      const txRes = await db.query<{
        id: string;
        initiated_by: string | null;
        source_user: string | null;
        dest_user: string | null;
      }>(
        `SELECT t.*, sa.user_id AS source_user, da.user_id AS dest_user
         FROM transactions t
         LEFT JOIN accounts sa ON sa.id = t.source_account_id
         LEFT JOIN accounts da ON da.id = t.destination_account_id
         WHERE t.id = $1`,
        [req.params.id]
      );
      const txRow = txRes.rows[0];
      if (!txRow) throw new NotFoundError('Transaction not found');

      if (
        req.auth!.role === 'customer' &&
        txRow.initiated_by !== req.auth!.userId &&
        txRow.source_user !== req.auth!.userId &&
        txRow.dest_user !== req.auth!.userId
      ) {
        throw new ForbiddenError('Not authorized to view this transaction');
      }

      const entriesRes = await db.query(
        `SELECT le.id, le.account_id, a.account_number, le.entry_type, le.amount::text, le.currency, le.running_balance::text, le.description, le.created_at
         FROM ledger_entries le
         JOIN accounts a ON a.id = le.account_id
         WHERE le.transaction_id = $1
         ORDER BY le.created_at ASC`,
        [req.params.id]
      );

      sendSuccess(req, res, { transaction: txRow, ledgerEntries: entriesRes.rows });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/:id/reverse',
    authenticate,
    requireRole('finance_admin', 'operations_analyst', 'platform_admin'),
    requireRecentReauth,
    async (req, res, next) => {
      try {
        const body = ReverseSchema.parse(req.body);
        const result = await transfersService.reverseTransaction({
          transactionId: String(req.params.id),
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          reason: body.reason,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        sendSuccess(req, res, result, 200);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
