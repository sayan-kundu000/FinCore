import crypto from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { DbClient } from '../../db/types.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { AuditService } from '../audit/audit.service.js';
import { sendSuccess } from '../../middleware/errorHandler.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../../utils/errors.js';
import { formatMoney2, formatMoneyFixed4, parseMoney } from '../../utils/money.js';
import type { UserRole } from '../../middleware/auth.js';

const CreateWalletSchema = z.object({
  label: z.string().min(2).max(80),
  currency: z.enum(['USD', 'EUR', 'GBP']).default('USD'),
});

const SimulatedDepositSchema = z.object({
  accountId: z.string().uuid(),
  amount: z.union([z.string(), z.number()]),
  description: z.string().max(200).optional(),
});

const UpdateProfileSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  phone: z.string().min(6).max(30).optional(),
  dailyTransferLimit: z.union([z.string(), z.number()]).optional(),
});

export function createAccountsRouter(
  db: DbClient,
  ledger: LedgerService,
  audit: AuditService,
  authenticate: RequestHandler,
  requireRole: (...roles: UserRole[]) => RequestHandler,
  requireRecentReauth: RequestHandler
): Router {
  const router = Router();

  router.get('/wallets', authenticate, async (req, res, next) => {
    try {
      const isStaff = req.auth!.role !== 'customer';
      const targetUserId = isStaff && typeof req.query.userId === 'string' ? req.query.userId : req.auth!.userId;

      const rows = await db.query<{
        wallet_id: string;
        account_id: string;
        account_number: string;
        label: string;
        currency: string;
        status: string;
        balance: string;
        held_balance: string;
        is_default: boolean;
        is_simulated: boolean;
        created_at: string;
      }>(
        `SELECT w.id AS wallet_id, a.id AS account_id, a.account_number, w.label, a.currency, a.status,
                a.balance::text, a.held_balance::text, w.is_default, w.is_simulated, w.created_at
         FROM wallets w
         JOIN accounts a ON a.id = w.account_id
         WHERE w.user_id = $1
         ORDER BY w.is_default DESC, w.created_at ASC`,
        [targetUserId]
      );

      const formatted = rows.rows.map((r) => {
        const bal = parseMoney(r.balance);
        const held = parseMoney(r.held_balance);
        const avail = bal - held;
        return {
          walletId: r.wallet_id,
          accountId: r.account_id,
          accountNumber: r.account_number,
          label: r.label,
          currency: r.currency,
          status: r.status,
          balance: formatMoney2(bal),
          heldBalance: formatMoney2(held),
          availableBalance: formatMoney2(avail),
          isDefault: r.is_default,
          isSimulated: r.is_simulated,
          simulationLabel: 'SIMULATED FUNDS (NO REAL MONEY)',
          createdAt: r.created_at,
        };
      });

      sendSuccess(req, res, { wallets: formatted });
    } catch (err) {
      next(err);
    }
  });

  router.post('/wallets', authenticate, async (req, res, next) => {
    try {
      const body = CreateWalletSchema.parse(req.body);
      const result = await db.withTransaction(async (tx) => {
        const accountId = crypto.randomUUID();
        const walletId = crypto.randomUUID();
        const accountNumber = `FC-${body.currency}-${Math.floor(10000000 + Math.random() * 89999999)}`;

        await tx.query(
          `INSERT INTO accounts (id, account_number, user_id, account_type, category, currency, status, balance, held_balance, is_simulated)
           VALUES ($1, $2, $3, 'LIABILITY', 'CUSTOMER_WALLET', $4, 'ACTIVE', 0.0000, 0.0000, TRUE)`,
          [accountId, accountNumber, req.auth!.userId, body.currency]
        );

        await tx.query(
          `INSERT INTO wallets (id, account_id, user_id, label, currency, is_default, is_simulated)
           VALUES ($1, $2, $3, $4, $5, FALSE, TRUE)`,
          [walletId, accountId, req.auth!.userId, `${body.label} (Simulated)`, body.currency]
        );

        await audit.record(
          {
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.role,
            action: 'WALLET_CREATED',
            resourceType: 'wallet',
            resourceId: walletId,
            requestId: req.requestId,
            ipAddress: req.ip,
            outcome: 'SUCCESS',
            details: { accountNumber, currency: body.currency },
          },
          tx
        );

        return {
          walletId,
          accountId,
          accountNumber,
          label: `${body.label} (Simulated)`,
          currency: body.currency,
          balance: '0.00',
          heldBalance: '0.00',
          availableBalance: '0.00',
          isSimulated: true,
        };
      });
      sendSuccess(req, res, { wallet: result }, 201);
    } catch (err) {
      next(err);
    }
  });

  router.post('/wallets/simulated-topup', authenticate, async (req, res, next) => {
    try {
      const body = SimulatedDepositSchema.parse(req.body);
      const amountScaled = parseMoney(body.amount);
      if (amountScaled <= 0n || amountScaled > parseMoney('50000.0000')) {
        throw new ValidationError('Simulated top-up amount must be between $0.01 and $50,000.00');
      }

      const result = await db.withTransaction(async (tx) => {
        const treasury = await ledger.getSystemAccount(tx, 'SYS_TREASURY_USD');
        const locked = await ledger.lockAccountsOrdered(tx, [treasury.id, body.accountId]);
        const target = locked.get(body.accountId);
        if (!target) throw new NotFoundError('Wallet account not found');
        if (target.user_id !== req.auth!.userId && req.auth!.role === 'customer') {
          throw new ForbiddenError('Cannot fund another user wallet');
        }

        const txId = crypto.randomUUID();
        const ref = `SIMTOP-${Date.now()}-${txId.slice(0, 6).toUpperCase()}`;
        await tx.query(
          `INSERT INTO transactions (id, reference_code, type, status, source_account_id, destination_account_id, amount, fee_amount, currency, description, initiated_by, settled_at)
           VALUES ($1, $2, 'DEPOSIT', 'SETTLED', $3, $4, $5::numeric, 0, $6, $7, $8, NOW())`,
          [
            txId,
            ref,
            treasury.id,
            body.accountId,
            formatMoneyFixed4(amountScaled),
            target.currency,
            body.description ?? 'Simulated sandbox wallet top-up',
            req.auth!.userId,
          ]
        );

        await ledger.postBalancedEntries(tx, {
          transactionId: txId,
          currency: target.currency,
          lockedAccounts: locked,
          legs: [
            {
              accountId: treasury.id,
              entryType: 'DEBIT',
              amountScaled,
              currency: target.currency,
              description: `Simulated top-up funding ${ref}`,
            },
            {
              accountId: body.accountId,
              entryType: 'CREDIT',
              amountScaled,
              currency: target.currency,
              description: `Simulated wallet credit ${ref}`,
            },
          ],
        });

        await audit.record(
          {
            actorUserId: req.auth!.userId,
            actorRole: req.auth!.role,
            action: 'SIMULATED_TOPUP',
            resourceType: 'account',
            resourceId: body.accountId,
            requestId: req.requestId,
            ipAddress: req.ip,
            outcome: 'SUCCESS',
            details: { amount: formatMoney2(amountScaled), referenceCode: ref },
          },
          tx
        );

        return { transactionId: txId, referenceCode: ref, creditedAmount: formatMoney2(amountScaled) };
      });

      sendSuccess(req, res, result, 201);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/profile', authenticate, async (req, res, next) => {
    try {
      const body = UpdateProfileSchema.parse(req.body);
      if (body.fullName) {
        await db.query('UPDATE users SET full_name = $1, updated_at = NOW() WHERE id = $2', [
          body.fullName.trim(),
          req.auth!.userId,
        ]);
      }
      if (body.phone) {
        await db.query('UPDATE customer_profiles SET phone = $1, updated_at = NOW() WHERE user_id = $2', [
          body.phone.trim(),
          req.auth!.userId,
        ]);
      }
      if (body.dailyTransferLimit !== undefined) {
        const limitScaled = parseMoney(body.dailyTransferLimit);
        if (limitScaled < 0n) throw new ValidationError('Limit cannot be negative');
        await db.query(
          'UPDATE customer_profiles SET daily_transfer_limit = $1::numeric, updated_at = NOW() WHERE user_id = $2',
          [formatMoneyFixed4(limitScaled), req.auth!.userId]
        );
      }
      await audit.record({
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.role,
        action: 'PROFILE_UPDATED',
        resourceType: 'customer_profile',
        resourceId: req.auth!.userId,
        requestId: req.requestId,
        ipAddress: req.ip,
        outcome: 'SUCCESS',
      });
      sendSuccess(req, res, { updated: true });
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    '/accounts/:id/status',
    authenticate,
    requireRole('finance_admin', 'platform_admin', 'operations_analyst'),
    requireRecentReauth,
    async (req, res, next) => {
      try {
        const status = z.enum(['ACTIVE', 'FROZEN']).parse(req.body?.status);
        const accountId = String(req.params.id);
        const upd = await db.query(
          `UPDATE accounts SET status = $1, updated_at = NOW() WHERE id = $2 AND category = 'CUSTOMER_WALLET' RETURNING id, account_number, status`,
          [status, accountId]
        );
        if (!upd.rows[0]) throw new NotFoundError('Customer wallet account not found');

        await audit.record({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'ACCOUNT_STATUS_CHANGED',
          resourceType: 'account',
          resourceId: accountId,
          requestId: req.requestId,
          ipAddress: req.ip,
          outcome: 'SUCCESS',
          details: { newStatus: status },
        });
        sendSuccess(req, res, { account: upd.rows[0] });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/ledger/invariant', authenticate, async (req, res, next) => {
    try {
      const report = await ledger.verifyGlobalInvariant();
      sendSuccess(req, res, report);
    } catch (err) {
      next(err);
    }
  });

  router.get('/ledger/entries', authenticate, async (req, res, next) => {
    try {
      const limit = Math.min(Math.max(Number(req.query.limit ?? 30), 1), 100);
      const offset = Math.max(Number(req.query.offset ?? 0), 0);
      const isStaff = req.auth!.role !== 'customer';

      const rows = isStaff
        ? await db.query(
            `SELECT le.id, le.transaction_id, t.reference_code, le.account_id, a.account_number,
                    le.entry_type, le.amount::text, le.currency, le.running_balance::text, le.description, le.created_at
             FROM ledger_entries le
             JOIN accounts a ON a.id = le.account_id
             JOIN transactions t ON t.id = le.transaction_id
             ORDER BY le.created_at DESC
             LIMIT $1 OFFSET $2`,
            [limit, offset]
          )
        : await db.query(
            `SELECT le.id, le.transaction_id, t.reference_code, le.account_id, a.account_number,
                    le.entry_type, le.amount::text, le.currency, le.running_balance::text, le.description, le.created_at
             FROM ledger_entries le
             JOIN accounts a ON a.id = le.account_id
             JOIN transactions t ON t.id = le.transaction_id
             WHERE a.user_id = $1
             ORDER BY le.created_at DESC
             LIMIT $2 OFFSET $3`,
            [req.auth!.userId, limit, offset]
          );

      sendSuccess(req, res, { entries: rows.rows }, 200, { pagination: { limit, offset, count: rows.rows.length } });
    } catch (err) {
      next(err);
    }
  });

  // Operations user directory for staff
  router.get(
    '/customers',
    authenticate,
    requireRole('support_agent', 'operations_analyst', 'finance_admin', 'platform_admin'),
    async (req, res, next) => {
      try {
        const resUsers = await db.query(
          `SELECT u.id, u.email, u.full_name, u.role, u.status, u.mfa_enabled,
                  cp.phone, cp.kyc_tier, cp.daily_transfer_limit::text, cp.is_flagged,
                  COUNT(w.id)::int AS wallet_count, COALESCE(SUM(a.balance), 0)::text AS total_balance
           FROM users u
           LEFT JOIN customer_profiles cp ON cp.user_id = u.id
           LEFT JOIN wallets w ON w.user_id = u.id
           LEFT JOIN accounts a ON a.id = w.account_id
           GROUP BY u.id, cp.id
           ORDER BY u.created_at DESC`
        );
        sendSuccess(req, res, { users: resUsers.rows });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
