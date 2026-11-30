import crypto from 'node:crypto';
import type { DbClient } from '../../db/types.js';
import type { AppConfig } from '../../config/env.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { AuditService } from '../audit/audit.service.js';
import { NotificationService } from '../notifications/notifications.service.js';
import { calculateTransferFee, formatMoney2, formatMoneyFixed4, parseMoney } from '../../utils/money.js';
import { sha256Hex, verifySecret } from '../../utils/crypto.js';
import {
  ConflictError,
  ForbiddenError,
  InsufficientFundsError,
  NotFoundError,
  UnprocessableError,
  ValidationError,
} from '../../utils/errors.js';
import { metrics } from '../../config/metrics.js';
import { logger } from '../../config/logger.js';

export type TransactionStatus = 'INITIATED' | 'PENDING' | 'PROCESSING' | 'SETTLED' | 'FAILED' | 'REVERSED';

const ALLOWED_TRANSITIONS: Record<TransactionStatus, TransactionStatus[]> = {
  INITIATED: ['PENDING', 'PROCESSING', 'FAILED'],
  PENDING: ['PROCESSING', 'SETTLED', 'FAILED'],
  PROCESSING: ['SETTLED', 'FAILED'],
  SETTLED: ['REVERSED'],
  FAILED: [],
  REVERSED: [],
};

export function assertValidStateTransition(from: TransactionStatus, to: TransactionStatus): void {
  if (!ALLOWED_TRANSITIONS[from]?.includes(to)) {
    throw new UnprocessableError(
      'ERR_INVALID_TRANSITION',
      `Invalid transaction state transition from ${from} to ${to}`
    );
  }
}

export interface CreateTransferInput {
  userId: string;
  userRole: string;
  userEmail: string;
  sourceAccountId: string;
  destinationAccountNumber?: string;
  beneficiaryId?: string;
  amount: string;
  currency?: string;
  description?: string;
  idempotencyKey: string;
  transactionPin?: string;
  simulateSettlementFailure?: boolean;
  requestId?: string;
  ipAddress?: string;
}

export class TransfersService {
  constructor(
    private db: DbClient,
    private cfg: AppConfig,
    private ledger: LedgerService,
    private audit: AuditService,
    private notifications: NotificationService
  ) {}

  async executeTransfer(input: CreateTransferInput): Promise<{ statusCode: number; payload: Record<string, unknown> }> {
    const amountScaled = parseMoney(input.amount);
    if (amountScaled <= 0n) {
      throw new ValidationError('Transfer amount must be greater than zero');
    }
    if (!input.idempotencyKey || input.idempotencyKey.trim().length < 6) {
      throw new ValidationError('Idempotency-Key header (min 6 characters) is required for transfers');
    }
    if (!input.destinationAccountNumber && !input.beneficiaryId) {
      throw new ValidationError('Either destinationAccountNumber or beneficiaryId must be provided');
    }

    const currency = (input.currency ?? 'USD').toUpperCase();
    const endpoint = 'POST:/api/v1/transfers';
    const requestHash = sha256Hex(
      JSON.stringify({
        sourceAccountId: input.sourceAccountId,
        destinationAccountNumber: input.destinationAccountNumber ?? null,
        beneficiaryId: input.beneficiaryId ?? null,
        amount: formatMoneyFixed4(amountScaled),
        currency,
        simulateSettlementFailure: Boolean(input.simulateSettlementFailure),
      })
    );

    // Check idempotency record first
    const existingIdem = await this.db.query<{
      id: string;
      request_hash: string;
      status: string;
      response_status: number | null;
      response_body: Record<string, unknown> | null;
    }>(
      `SELECT id, request_hash, status, response_status, response_body
       FROM idempotency_keys
       WHERE scope_user_id = $1 AND endpoint = $2 AND idempotency_key = $3`,
      [input.userId, endpoint, input.idempotencyKey]
    );

    if (existingIdem.rows[0]) {
      const rec = existingIdem.rows[0];
      if (rec.request_hash !== requestHash) {
        throw new ConflictError(
          'ERR_IDEMPOTENCY_CONFLICT',
          'Idempotency-Key was already used with a different transfer payload'
        );
      }
      if (rec.status === 'IN_PROGRESS') {
        throw new ConflictError(
          'ERR_IDEMPOTENCY_IN_PROGRESS',
          'An identical transfer request is currently being processed'
        );
      }
      if (rec.status === 'COMPLETED' && rec.response_body) {
        metrics.increment('transfers_idempotent_replay');
        return {
          statusCode: rec.response_status ?? 201,
          payload: { ...rec.response_body, idempotentReplay: true },
        };
      }
    }

    // Transaction PIN confirmation for transfers >= $500.00 (Assessment 04)
    if (amountScaled >= parseMoney('500.0000')) {
      const userRes = await this.db.query<{ transaction_pin_hash: string | null }>(
        'SELECT transaction_pin_hash FROM users WHERE id = $1',
        [input.userId]
      );
      const pinHash = userRes.rows[0]?.transaction_pin_hash;
      if (pinHash) {
        if (!input.transactionPin) {
          throw new ForbiddenError(
            'Transfers of $500.00 or more require transactionPin confirmation',
            'ERR_TX_CONFIRMATION_REQUIRED'
          );
        }
        const pinOk = await verifySecret(input.transactionPin, pinHash);
        if (!pinOk) {
          await this.audit.record({
            actorUserId: input.userId,
            actorRole: input.userRole,
            action: 'TRANSFER_CONFIRMATION_FAILED',
            resourceType: 'account',
            resourceId: input.sourceAccountId,
            requestId: input.requestId,
            ipAddress: input.ipAddress,
            outcome: 'DENIED',
          });
          throw new ForbiddenError('Invalid transaction confirmation PIN', 'ERR_INVALID_TX_PIN');
        }
      }
    }

    const feeScaled = calculateTransferFee(amountScaled);
    const totalDebitScaled = amountScaled + feeScaled;
    const idemId = crypto.randomUUID();

    // Reserve idempotency slot before executing transaction
    if (!existingIdem.rows[0]) {
      try {
        await this.db.query(
          `INSERT INTO idempotency_keys (id, scope_user_id, endpoint, idempotency_key, request_hash, status, expires_at)
           VALUES ($1, $2, $3, $4, $5, 'IN_PROGRESS', NOW() + INTERVAL '24 hours')`,
          [idemId, input.userId, endpoint, input.idempotencyKey, requestHash]
        );
      } catch {
        throw new ConflictError(
          'ERR_IDEMPOTENCY_IN_PROGRESS',
          'Concurrent duplicate transfer detected; please retry safely'
        );
      }
    } else {
      await this.db.query(
        `UPDATE idempotency_keys SET status = 'IN_PROGRESS' WHERE id = $1`,
        [existingIdem.rows[0].id]
      );
    }

    try {
      const result = await this.db.withTransaction(async (tx) => {
        // Resolve destination account
        let destinationAccountId: string;
        let resolvedBeneficiaryId: string | null = input.beneficiaryId ?? null;
        let targetAccountNumber = input.destinationAccountNumber;

        if (input.beneficiaryId) {
          const benRes = await tx.query<{ id: string; account_number: string; status: string; user_id: string }>(
            `SELECT id, account_number, status, user_id FROM beneficiaries WHERE id = $1`,
            [input.beneficiaryId]
          );
          const ben = benRes.rows[0];
          if (!ben || ben.user_id !== input.userId) {
            throw new NotFoundError('Beneficiary not found for this customer');
          }
          if (ben.status === 'BLOCKED') {
            throw new UnprocessableError('ERR_BENEFICIARY_BLOCKED', 'Selected beneficiary is blocked');
          }
          targetAccountNumber = ben.account_number;
        }

        const internalDstRes = await tx.query<{ id: string; currency: string; status: string }>(
          `SELECT id, currency, status FROM accounts WHERE account_number = $1`,
          [targetAccountNumber]
        );
        const clearingAcc = await this.ledger.getSystemAccount(tx, 'SYS_CLEARING_USD');
        const feeAcc = await this.ledger.getSystemAccount(tx, 'SYS_FEE_REVENUE_USD');

        if (internalDstRes.rows[0]) {
          destinationAccountId = internalDstRes.rows[0].id;
        } else {
          // External simulated bank beneficiary settles via platform clearing account
          destinationAccountId = clearingAcc.id;
        }

        if (destinationAccountId === input.sourceAccountId) {
          throw new ValidationError('Source and destination accounts must be different');
        }

        const lockIds = [input.sourceAccountId, destinationAccountId];
        if (feeScaled > 0n) lockIds.push(feeAcc.id);
        const locked = await this.ledger.lockAccountsOrdered(tx, lockIds);

        const srcAcc = locked.get(input.sourceAccountId)!;
        if (srcAcc.user_id !== input.userId && input.userRole === 'customer') {
          throw new ForbiddenError('You can only transfer from your own wallet');
        }
        if (srcAcc.status !== 'ACTIVE') {
          throw new UnprocessableError('ERR_ACCOUNT_FROZEN', `Source wallet is ${srcAcc.status}`);
        }
        if (srcAcc.currency !== currency) {
          throw new ValidationError(`Source wallet currency (${srcAcc.currency}) does not match ${currency}`);
        }

        const srcAvailable = parseMoney(srcAcc.balance) - parseMoney(srcAcc.held_balance);
        if (srcAvailable < totalDebitScaled) {
          throw new InsufficientFundsError(
            `Available balance $${formatMoney2(srcAvailable)} is less than required $${formatMoney2(totalDebitScaled)} (including $${formatMoney2(feeScaled)} fee)`
          );
        }

        const txId = crypto.randomUUID();
        const refCode = `TX-${Date.now()}-${txId.slice(0, 8).toUpperCase()}`;

        await tx.query(
          `INSERT INTO transactions
           (id, reference_code, type, status, source_account_id, destination_account_id, beneficiary_id, amount, fee_amount, currency, description, idempotency_key, initiated_by, metadata)
           VALUES ($1, $2, 'TRANSFER', 'INITIATED', $3, $4, $5, $6::numeric, $7::numeric, $8, $9, $10, $11, $12::jsonb)`,
          [
            txId,
            refCode,
            input.sourceAccountId,
            destinationAccountId,
            resolvedBeneficiaryId,
            formatMoneyFixed4(amountScaled),
            formatMoneyFixed4(feeScaled),
            currency,
            input.description ?? `Simulated transfer to ${targetAccountNumber}`,
            input.idempotencyKey,
            input.userId,
            JSON.stringify({ targetAccountNumber, simulated: true }),
          ]
        );

        assertValidStateTransition('INITIATED', 'PROCESSING');
        await tx.query(`UPDATE transactions SET status = 'PROCESSING', updated_at = NOW() WHERE id = $1`, [txId]);

        // Place hold while settlement is in flight (demonstrates hold + settlement failure recovery!)
        const holdId = await this.ledger.placeHold(tx, {
          accountId: input.sourceAccountId,
          amountScaled: totalDebitScaled,
          reason: `Transfer hold ${refCode}`,
          transactionId: txId,
        });

        if (input.simulateSettlementFailure) {
          await this.ledger.releaseHold(tx, holdId, 'RELEASED');
          assertValidStateTransition('PROCESSING', 'FAILED');
          await tx.query(
            `UPDATE transactions SET status = 'FAILED', failure_reason = $1, updated_at = NOW() WHERE id = $2`,
            ['Simulated clearing house settlement failure', txId]
          );
          await this.audit.record(
            {
              actorUserId: input.userId,
              actorRole: input.userRole,
              action: 'TRANSFER_SETTLEMENT_FAILED',
              resourceType: 'transaction',
              resourceId: txId,
              requestId: input.requestId,
              ipAddress: input.ipAddress,
              outcome: 'FAILURE',
              details: { referenceCode: refCode, holdReleased: true },
            },
            tx
          );
          metrics.increment('transfers_failed');
          return {
            transaction: {
              id: txId,
              referenceCode: refCode,
              status: 'FAILED',
              amount: formatMoney2(amountScaled),
              feeAmount: formatMoney2(feeScaled),
              currency,
              failureReason: 'Simulated clearing house settlement failure (hold released)',
            },
          };
        }

        // Release hold and post atomic double-entry ledger legs
        await this.ledger.releaseHold(tx, holdId, 'CAPTURED');

        const legs = [
          {
            accountId: input.sourceAccountId,
            entryType: 'DEBIT' as const,
            amountScaled,
            currency,
            description: `Transfer debit ${refCode}`,
          },
          {
            accountId: destinationAccountId,
            entryType: 'CREDIT' as const,
            amountScaled,
            currency,
            description: `Transfer credit ${refCode}`,
          },
        ];

        if (feeScaled > 0n) {
          legs.push(
            {
              accountId: input.sourceAccountId,
              entryType: 'DEBIT' as const,
              amountScaled: feeScaled,
              currency,
              description: `Transfer fee ${refCode}`,
            },
            {
              accountId: feeAcc.id,
              entryType: 'CREDIT' as const,
              amountScaled: feeScaled,
              currency,
              description: `Platform fee revenue ${refCode}`,
            }
          );
        }

        // Refresh locked accounts after hold update so version numbers match
        const freshLocked = await this.ledger.lockAccountsOrdered(tx, lockIds);
        await this.ledger.postBalancedEntries(tx, {
          transactionId: txId,
          currency,
          legs,
          lockedAccounts: freshLocked,
        });

        assertValidStateTransition('PROCESSING', 'SETTLED');
        await tx.query(
          `UPDATE transactions SET status = 'SETTLED', settled_at = NOW(), updated_at = NOW() WHERE id = $1`,
          [txId]
        );

        await this.audit.record(
          {
            actorUserId: input.userId,
            actorRole: input.userRole,
            action: 'TRANSFER_SETTLED',
            resourceType: 'transaction',
            resourceId: txId,
            requestId: input.requestId,
            ipAddress: input.ipAddress,
            outcome: 'SUCCESS',
            details: {
              referenceCode: refCode,
              amount: formatMoney2(amountScaled),
              fee: formatMoney2(feeScaled),
              targetAccountNumber,
            },
          },
          tx
        );

        await this.notifications.sendSandbox(
          {
            userId: input.userId,
            channel: 'EMAIL_SANDBOX',
            recipient: input.userEmail,
            subject: `FinCore Simulated Transfer Settled (${refCode})`,
            body: `Your simulated transfer of $${formatMoney2(amountScaled)} (fee $${formatMoney2(feeScaled)}) to ${targetAccountNumber} settled.`,
            metadata: { transactionId: txId, referenceCode: refCode },
          },
          tx
        );

        metrics.increment('transfers_settled');
        return {
          transaction: {
            id: txId,
            referenceCode: refCode,
            status: 'SETTLED',
            amount: formatMoney2(amountScaled),
            feeAmount: formatMoney2(feeScaled),
            currency,
            sourceAccountId: input.sourceAccountId,
            destinationAccountId,
            targetAccountNumber,
            simulated: true,
          },
        };
      });

      const finalStatusCode = (result.transaction as { status: string }).status === 'FAILED' ? 422 : 201;
      await this.db.query(
        `UPDATE idempotency_keys
         SET status = 'COMPLETED', response_status = $1, response_body = $2::jsonb
         WHERE scope_user_id = $3 AND endpoint = $4 AND idempotency_key = $5`,
        [finalStatusCode, JSON.stringify(result), input.userId, endpoint, input.idempotencyKey]
      );

      // Fire non-blocking risk evaluation against FastAPI analytics (fails gracefully with timeout)
      void this.evaluateTransactionRisk(input.userId, (result.transaction as { id: string }).id, amountScaled);

      return { statusCode: finalStatusCode, payload: result };
    } catch (err) {
      await this.db.query(
        `UPDATE idempotency_keys SET status = 'FAILED'
         WHERE scope_user_id = $1 AND endpoint = $2 AND idempotency_key = $3`,
        [input.userId, endpoint, input.idempotencyKey]
      );
      throw err;
    }
  }

  async reverseTransaction(params: {
    transactionId: string;
    actorUserId: string;
    actorRole: string;
    reason: string;
    requestId?: string;
    ipAddress?: string;
  }) {
    return this.db.withTransaction(async (tx) => {
      const origRes = await tx.query<{
        id: string;
        reference_code: string;
        status: TransactionStatus;
        source_account_id: string | null;
        destination_account_id: string | null;
        amount: string;
        fee_amount: string;
        currency: string;
      }>(
        `SELECT id, reference_code, status, source_account_id, destination_account_id, amount::text, fee_amount::text, currency
         FROM transactions WHERE id = $1 FOR UPDATE`,
        [params.transactionId]
      );
      const orig = origRes.rows[0];
      if (!orig) throw new NotFoundError('Original transaction not found');
      assertValidStateTransition(orig.status, 'REVERSED');
      if (!orig.source_account_id || !orig.destination_account_id) {
        throw new UnprocessableError('ERR_CANNOT_REVERSE', 'Transaction cannot be reversed without source and destination accounts');
      }

      const amountScaled = parseMoney(orig.amount);
      const feeScaled = parseMoney(orig.fee_amount);
      const feeAcc = await this.ledger.getSystemAccount(tx, 'SYS_FEE_REVENUE_USD');
      const lockIds = [orig.source_account_id, orig.destination_account_id];
      if (feeScaled > 0n) lockIds.push(feeAcc.id);
      const locked = await this.ledger.lockAccountsOrdered(tx, lockIds);

      const revId = crypto.randomUUID();
      const revRef = `REV-${Date.now()}-${revId.slice(0, 8).toUpperCase()}`;

      await tx.query(
        `INSERT INTO transactions
         (id, reference_code, type, status, source_account_id, destination_account_id, amount, fee_amount, currency, description, related_transaction_id, initiated_by, settled_at)
         VALUES ($1, $2, 'REVERSAL', 'SETTLED', $3, $4, $5::numeric, 0, $6, $7, $8, $9, NOW())`,
        [
          revId,
          revRef,
          orig.destination_account_id,
          orig.source_account_id,
          formatMoneyFixed4(amountScaled),
          orig.currency,
          `Reversal of ${orig.reference_code}: ${params.reason}`,
          orig.id,
          params.actorUserId,
        ]
      );

      const legs = [
        {
          accountId: orig.destination_account_id,
          entryType: 'DEBIT' as const,
          amountScaled,
          currency: orig.currency,
          description: `Reversal debit for ${orig.reference_code}`,
        },
        {
          accountId: orig.source_account_id,
          entryType: 'CREDIT' as const,
          amountScaled,
          currency: orig.currency,
          description: `Reversal credit for ${orig.reference_code}`,
        },
      ];

      if (feeScaled > 0n) {
        legs.push(
          {
            accountId: feeAcc.id,
            entryType: 'DEBIT' as const,
            amountScaled: feeScaled,
            currency: orig.currency,
            description: `Fee reversal debit for ${orig.reference_code}`,
          },
          {
            accountId: orig.source_account_id,
            entryType: 'CREDIT' as const,
            amountScaled: feeScaled,
            currency: orig.currency,
            description: `Fee refund credit for ${orig.reference_code}`,
          }
        );
      }

      await this.ledger.postBalancedEntries(tx, {
        transactionId: revId,
        currency: orig.currency,
        legs,
        lockedAccounts: locked,
      });

      await tx.query(`UPDATE transactions SET status = 'REVERSED', updated_at = NOW() WHERE id = $1`, [orig.id]);
      await this.audit.record(
        {
          actorUserId: params.actorUserId,
          actorRole: params.actorRole,
          action: 'TRANSACTION_REVERSED',
          resourceType: 'transaction',
          resourceId: orig.id,
          requestId: params.requestId,
          ipAddress: params.ipAddress,
          outcome: 'SUCCESS',
          details: { reversalTransactionId: revId, reason: params.reason },
        },
        tx
      );

      metrics.increment('transfers_reversed');
      return {
        originalTransactionId: orig.id,
        reversalTransactionId: revId,
        referenceCode: revRef,
        status: 'REVERSED',
        refundedAmount: formatMoney2(amountScaled + feeScaled),
      };
    });
  }

  private async evaluateTransactionRisk(userId: string, transactionId: string, amountScaled: bigint): Promise<void> {
    try {
      const recentRes = await this.db.query<{ cnt: string; avg_amt: string }>(
        `SELECT COUNT(*)::text AS cnt, COALESCE(AVG(amount), 0)::text AS avg_amt
         FROM transactions
         WHERE initiated_by = $1 AND created_at >= NOW() - INTERVAL '1 hour'`,
        [userId]
      );
      const benRes = await this.db.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM beneficiaries
         WHERE user_id = $1 AND created_at >= NOW() - INTERVAL '24 hours'`,
        [userId]
      );

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.cfg.ANALYTICS_TIMEOUT_MS);
      const resp = await fetch(`${this.cfg.ANALYTICS_SERVICE_URL}/api/v1/risk/score`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Token': this.cfg.ANALYTICS_INTERNAL_TOKEN,
        },
        body: JSON.stringify({
          user_id: userId,
          transaction_id: transactionId,
          amount: formatMoney2(amountScaled),
          recent_1h_tx_count: Number(recentRes.rows[0]?.cnt ?? 1),
          historical_avg_amount: Number(recentRes.rows[0]?.avg_amt ?? 100).toFixed(2),
          new_beneficiaries_24h: Number(benRes.rows[0]?.cnt ?? 0),
          hour_of_day_utc: new Date().getUTCHours(),
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!resp.ok) return;
      const riskData = (await resp.json()) as {
        risk_score: number;
        severity: string;
        rule_codes: string[];
        explanation: string;
        disclaimer: string;
      };

      if (riskData.risk_score >= 45) {
        await this.db.query(
          `INSERT INTO risk_alerts (id, user_id, transaction_id, risk_score, severity, rule_codes, explanation, decision_disclaimer, status)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, 'OPEN')`,
          [
            crypto.randomUUID(),
            userId,
            transactionId,
            riskData.risk_score,
            riskData.severity,
            JSON.stringify(riskData.rule_codes),
            riskData.explanation,
            riskData.disclaimer,
          ]
        );
        metrics.increment('risk_alerts_created');
      }
    } catch (err) {
      logger.warn('Analytics risk evaluation skipped (timeout or service unavailable)', {
        transactionId,
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  }
}
