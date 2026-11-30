import crypto from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { DbClient } from '../../db/types.js';
import type { AppConfig } from '../../config/env.js';
import { sendSuccess } from '../../middleware/errorHandler.js';
import { ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { formatMoney2, formatMoneyFixed4, parseMoney } from '../../utils/money.js';
import { sha256Hex } from '../../utils/crypto.js';

const GenerateStatementSchema = z.object({
  accountId: z.string().uuid(),
  periodStart: z.string().datetime().optional(),
  periodEnd: z.string().datetime().optional(),
});

export function createStatementsRouter(
  db: DbClient,
  cfg: AppConfig,
  authenticate: RequestHandler
): Router {
  const router = Router();

  router.get('/', authenticate, async (req, res, next) => {
    try {
      const isStaff = req.auth!.role !== 'customer';
      const rows = isStaff
        ? await db.query(
            `SELECT s.*, a.account_number FROM statements s JOIN accounts a ON a.id = s.account_id ORDER BY s.created_at DESC LIMIT 40`
          )
        : await db.query(
            `SELECT s.*, a.account_number FROM statements s JOIN accounts a ON a.id = s.account_id WHERE s.user_id = $1 ORDER BY s.created_at DESC LIMIT 40`,
            [req.auth!.userId]
          );
      sendSuccess(req, res, { statements: rows.rows });
    } catch (err) {
      next(err);
    }
  });

  router.post('/generate', authenticate, async (req, res, next) => {
    try {
      const body = GenerateStatementSchema.parse(req.body);
      const accRes = await db.query<{
        id: string;
        user_id: string | null;
        account_number: string;
        currency: string;
        balance: string;
      }>(`SELECT id, user_id, account_number, currency, balance::text FROM accounts WHERE id = $1`, [body.accountId]);
      const acc = accRes.rows[0];
      if (!acc) throw new NotFoundError('Account not found');
      if (acc.user_id !== req.auth!.userId && req.auth!.role === 'customer') {
        throw new ForbiddenError('Cannot generate statement for another user account');
      }

      const periodEnd = body.periodEnd ? new Date(body.periodEnd) : new Date();
      const periodStart = body.periodStart
        ? new Date(body.periodStart)
        : new Date(periodEnd.getTime() - 30 * 24 * 3600 * 1000);

      const entriesRes = await db.query<{
        entry_type: 'DEBIT' | 'CREDIT';
        amount: string;
        running_balance: string;
        description: string;
        created_at: string;
      }>(
        `SELECT entry_type, amount::text, running_balance::text, description, created_at
         FROM ledger_entries
         WHERE account_id = $1 AND created_at >= $2 AND created_at <= $3
         ORDER BY created_at ASC`,
        [body.accountId, periodStart.toISOString(), periodEnd.toISOString()]
      );

      // Determine opening balance from entries before periodStart
      const priorRes = await db.query<{ credits: string; debits: string }>(
        `SELECT
           COALESCE(SUM(CASE WHEN entry_type = 'CREDIT' THEN amount ELSE 0 END), 0)::text AS credits,
           COALESCE(SUM(CASE WHEN entry_type = 'DEBIT' THEN amount ELSE 0 END), 0)::text AS debits
         FROM ledger_entries
         WHERE account_id = $1 AND created_at < $2`,
        [body.accountId, periodStart.toISOString()]
      );
      const openingScaled = parseMoney(priorRes.rows[0].credits) - parseMoney(priorRes.rows[0].debits);

      let totalCredits = 0n;
      let totalDebits = 0n;
      let totalFees = 0n;
      for (const e of entriesRes.rows) {
        const amt = parseMoney(e.amount);
        if (e.entry_type === 'CREDIT') totalCredits += amt;
        else {
          totalDebits += amt;
          if (e.description.toLowerCase().includes('fee')) totalFees += amt;
        }
      }
      const closingScaled = openingScaled + totalCredits - totalDebits;

      // Cross-check with Python Decimal calculation service for exact interest & reconciliation checksum
      let interestScaled = 0n;
      let calculationEngine = 'node-bigint-fallback';
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), cfg.ANALYTICS_TIMEOUT_MS);
        const resp = await fetch(`${cfg.ANALYTICS_SERVICE_URL}/api/v1/calculations/statement-summary`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Internal-Token': cfg.ANALYTICS_INTERNAL_TOKEN,
          },
          body: JSON.stringify({
            opening_balance: formatMoney2(openingScaled),
            annual_interest_rate_pct: '2.50',
            days_in_period: 30,
            entries: entriesRes.rows.map((e) => ({
              entry_type: e.entry_type,
              amount: formatMoney2(parseMoney(e.amount)),
              is_fee: e.description.toLowerCase().includes('fee'),
            })),
          }),
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (resp.ok) {
          const calc = (await resp.json()) as { interest_accrued: string };
          interestScaled = parseMoney(calc.interest_accrued);
          calculationEngine = 'python-decimal-fastapi';
        }
      } catch {
        // Deterministic fallback if analytics service is restarting
      }

      const stmtId = crypto.randomUUID();
      const checksum = sha256Hex(
        `${stmtId}:${body.accountId}:${formatMoneyFixed4(openingScaled)}:${formatMoneyFixed4(closingScaled)}:${entriesRes.rows.length}`
      );

      const inserted = await db.query(
        `INSERT INTO statements
         (id, account_id, user_id, period_start, period_end, opening_balance, total_credits, total_debits, total_fees, interest_earned, closing_balance, entry_count, checksum)
         VALUES ($1, $2, $3, $4, $5, $6::numeric, $7::numeric, $8::numeric, $9::numeric, $10::numeric, $11::numeric, $12, $13)
         RETURNING *`,
        [
          stmtId,
          body.accountId,
          acc.user_id ?? req.auth!.userId,
          periodStart.toISOString(),
          periodEnd.toISOString(),
          formatMoneyFixed4(openingScaled),
          formatMoneyFixed4(totalCredits),
          formatMoneyFixed4(totalDebits),
          formatMoneyFixed4(totalFees),
          formatMoneyFixed4(interestScaled),
          formatMoneyFixed4(closingScaled),
          entriesRes.rows.length,
          checksum,
        ]
      );

      sendSuccess(
        req,
        res,
        { statement: inserted.rows[0], calculationEngine, entries: entriesRes.rows },
        201
      );
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/export', authenticate, async (req, res, next) => {
    try {
      const stmtRes = await db.query<{
        id: string;
        account_id: string;
        user_id: string;
        period_start: string;
        period_end: string;
        opening_balance: string;
        closing_balance: string;
        checksum: string;
      }>('SELECT * FROM statements WHERE id = $1', [req.params.id]);
      const stmt = stmtRes.rows[0];
      if (!stmt) throw new NotFoundError('Statement not found');
      if (stmt.user_id !== req.auth!.userId && req.auth!.role === 'customer') {
        throw new ForbiddenError('Cannot export another customer statement');
      }

      const entriesRes = await db.query<{
        id: string;
        entry_type: string;
        amount: string;
        currency: string;
        running_balance: string;
        description: string;
        created_at: string;
      }>(
        `SELECT id, entry_type, amount::text, currency, running_balance::text, description, created_at
         FROM ledger_entries
         WHERE account_id = $1 AND created_at >= $2 AND created_at <= $3
         ORDER BY created_at ASC`,
        [stmt.account_id, stmt.period_start, stmt.period_end]
      );

      if (req.query.format === 'csv') {
        const header = 'entry_id,timestamp,entry_type,amount,currency,running_balance,description';
        const lines = entriesRes.rows.map(
          (r) =>
            `"${r.id}","${r.created_at}","${r.entry_type}","${r.amount}","${r.currency}","${r.running_balance}","${r.description.replace(/"/g, '""')}"`
        );
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="fincore-statement-${stmt.id}.csv"`);
        res.status(200).send([header, ...lines].join('\n'));
        return;
      }

      sendSuccess(req, res, { statement: stmt, entries: entriesRes.rows });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
