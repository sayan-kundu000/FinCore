import crypto from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import type { DbClient } from '../../db/types.js';
import { AuditService } from '../audit/audit.service.js';
import { sendSuccess } from '../../middleware/errorHandler.js';
import { NotFoundError } from '../../utils/errors.js';
import { formatMoney2, formatMoneyFixed4, parseMoney } from '../../utils/money.js';
import type { UserRole } from '../../middleware/auth.js';

export function createReconciliationRouter(
  db: DbClient,
  audit: AuditService,
  authenticate: RequestHandler,
  requireRole: (...roles: UserRole[]) => RequestHandler
): Router {
  const router = Router();
  const staffOnly = requireRole('operations_analyst', 'finance_admin', 'platform_admin');

  router.post('/run', authenticate, staffOnly, async (req, res, next) => {
    try {
      const result = await db.withTransaction(async (tx) => {
        const runId = crypto.randomUUID();
        await tx.query(
          `INSERT INTO reconciliation_runs (id, run_by, status, total_checked, matched_count, mismatch_count, discrepancy_amount, notes)
           VALUES ($1, $2, 'COMPLETED', 0, 0, 0, 0, 'Running reconciliation')`,
          [runId, req.auth!.userId]
        );

        // Compare settlements + provider_events against internal transactions
        const settlementsRes = await tx.query<{
          id: string;
          payment_intent_id: string | null;
          transaction_id: string | null;
          provider_event_id: string | null;
          gross_amount: string;
          status: string;
          pi_amount: string | null;
          tx_amount: string | null;
          tx_status: string | null;
        }>(
          `SELECT s.id, s.payment_intent_id, s.transaction_id, s.provider_event_id,
                  s.gross_amount::text, s.status,
                  pi.amount::text AS pi_amount,
                  t.amount::text AS tx_amount,
                  t.status AS tx_status
           FROM settlements s
           LEFT JOIN payment_intents pi ON pi.id = s.payment_intent_id
           LEFT JOIN transactions t ON t.id = s.transaction_id`
        );

        let matchedCount = 0;
        let mismatchCount = 0;
        let discrepancyScaled = 0n;
        const items: unknown[] = [];

        for (const s of settlementsRes.rows) {
          const provAmt = parseMoney(s.gross_amount);
          const expectedAmt = s.tx_amount ? parseMoney(s.tx_amount) : s.pi_amount ? parseMoney(s.pi_amount) : 0n;

          let matchStatus: string = 'MATCHED';
          let notes = 'Settlement amount and status verified against ledger transaction';

          if (s.status === 'MISMATCHED' || (expectedAmt > 0n && provAmt !== expectedAmt)) {
            matchStatus = 'AMOUNT_MISMATCH';
            const diff = provAmt > expectedAmt ? provAmt - expectedAmt : expectedAmt - provAmt;
            discrepancyScaled += diff;
            mismatchCount += 1;
            notes = `Provider settlement $${formatMoney2(provAmt)} differs from expected $${formatMoney2(expectedAmt)}`;
          } else if (s.status === 'SETTLED' && !s.transaction_id) {
            matchStatus = 'MISSING_INTERNAL';
            discrepancyScaled += provAmt;
            mismatchCount += 1;
            notes = 'Provider settled event has no linked internal ledger transaction';
          } else if (s.status === 'FAILED' && s.tx_status === 'SETTLED') {
            matchStatus = 'STATUS_MISMATCH';
            discrepancyScaled += expectedAmt;
            mismatchCount += 1;
            notes = 'Provider settlement marked FAILED while internal transaction is SETTLED';
          } else {
            matchedCount += 1;
          }

          const itemId = crypto.randomUUID();
          await tx.query(
            `INSERT INTO reconciliation_items (id, run_id, transaction_id, provider_event_id, expected_amount, provider_amount, match_status, notes, resolved)
             VALUES ($1, $2, $3, $4, $5::numeric, $6::numeric, $7, $8, $9)`,
            [
              itemId,
              runId,
              s.transaction_id,
              s.provider_event_id,
              formatMoneyFixed4(expectedAmt),
              formatMoneyFixed4(provAmt),
              matchStatus,
              notes,
              matchStatus === 'MATCHED',
            ]
          );
          items.push({
            id: itemId,
            transactionId: s.transaction_id,
            providerEventId: s.provider_event_id,
            expectedAmount: formatMoney2(expectedAmt),
            providerAmount: formatMoney2(provAmt),
            matchStatus,
            notes,
          });
        }

        const runStatus = mismatchCount > 0 ? 'DISCREPANCIES_FOUND' : 'COMPLETED';
        await tx.query(
          `UPDATE reconciliation_runs
           SET status = $1, total_checked = $2, matched_count = $3, mismatch_count = $4, discrepancy_amount = $5::numeric, notes = $6
           WHERE id = $7`,
          [
            runStatus,
            settlementsRes.rows.length,
            matchedCount,
            mismatchCount,
            formatMoneyFixed4(discrepancyScaled),
            mismatchCount > 0 ? 'Discrepancies flagged for finance review' : 'All settlements matched cleanly',
            runId,
          ]
        );

        // Insert run row first? Note FK reconciliation_items(run_id) -> reconciliation_runs(id)!
        return {
          runId,
          status: runStatus,
          totalChecked: settlementsRes.rows.length,
          matchedCount,
          mismatchCount,
          discrepancyAmount: formatMoney2(discrepancyScaled),
          items,
        };
      });

      await audit.record({
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'RECONCILIATION_RUN_EXECUTED',
        resourceType: 'reconciliation_run',
        resourceId: result.runId,
        requestId: req.requestId,
        outcome: 'SUCCESS',
        details: { mismatchCount: result.mismatchCount, discrepancyAmount: result.discrepancyAmount },
      });

      sendSuccess(req, res, result, 201);
    } catch (err) {
      next(err);
    }
  });

  router.get('/runs', authenticate, staffOnly, async (req, res, next) => {
    try {
      const runsRes = await db.query(
        `SELECT r.*, u.email AS run_by_email
         FROM reconciliation_runs r
         LEFT JOIN users u ON u.id = r.run_by
         ORDER BY r.created_at DESC LIMIT 25`
      );
      const itemsRes = await db.query(
        `SELECT * FROM reconciliation_items ORDER BY created_at DESC LIMIT 100`
      );
      sendSuccess(req, res, { runs: runsRes.rows, items: itemsRes.rows });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/items/:id/resolve', authenticate, staffOnly, async (req, res, next) => {
    try {
      const upd = await db.query(
        `UPDATE reconciliation_items SET resolved = TRUE WHERE id = $1 RETURNING *`,
        [req.params.id]
      );
      if (!upd.rows[0]) throw new NotFoundError('Reconciliation item not found');
      sendSuccess(req, res, { item: upd.rows[0] });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
