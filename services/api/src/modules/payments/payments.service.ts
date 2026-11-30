import crypto from 'node:crypto';
import type { DbClient } from '../../db/types.js';
import type { AppConfig } from '../../config/env.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { AuditService } from '../audit/audit.service.js';
import { NotificationService } from '../notifications/notifications.service.js';
import { formatMoney2, formatMoneyFixed4, parseMoney } from '../../utils/money.js';
import { signWebhookPayload, verifyWebhookSignature } from '../../utils/crypto.js';
import { ForbiddenError, NotFoundError, UnauthorizedError, UnprocessableError, ValidationError } from '../../utils/errors.js';
import { metrics } from '../../config/metrics.js';

export class PaymentsService {
  constructor(
    private db: DbClient,
    private cfg: AppConfig,
    private ledger: LedgerService,
    private audit: AuditService,
    private notifications: NotificationService
  ) {}

  async createPaymentIntent(input: {
    userId: string;
    userRole: string;
    walletAccountId: string;
    amount: string;
    currency: string;
    idempotencyKey?: string;
    requestId?: string;
  }) {
    const amountScaled = parseMoney(input.amount);
    if (amountScaled <= 0n) throw new ValidationError('Payment intent amount must be positive');

    const accRes = await this.db.query<{ id: string; user_id: string | null; currency: string }>(
      'SELECT id, user_id, currency FROM accounts WHERE id = $1',
      [input.walletAccountId]
    );
    const acc = accRes.rows[0];
    if (!acc) throw new NotFoundError('Wallet account not found');
    if (acc.user_id !== input.userId && input.userRole === 'customer') {
      throw new ForbiddenError('Cannot create payment intent for another customer wallet');
    }

    if (input.idempotencyKey) {
      const existing = await this.db.query(
        `SELECT * FROM payment_intents WHERE user_id = $1 AND idempotency_key = $2`,
        [input.userId, input.idempotencyKey]
      );
      if (existing.rows[0]) return existing.rows[0];
    }

    const id = crypto.randomUUID();
    const providerIntentId = `pi_sim_${crypto.randomBytes(10).toString('hex')}`;
    const clientSecret = `cs_sim_${crypto.randomBytes(12).toString('hex')}`;

    const inserted = await this.db.query(
      `INSERT INTO payment_intents (id, provider, provider_intent_id, user_id, wallet_account_id, amount, currency, status, client_secret, idempotency_key)
       VALUES ($1, 'SIMULATED_PAY', $2, $3, $4, $5::numeric, $6, 'REQUIRES_CONFIRMATION', $7, $8)
       RETURNING id, provider, provider_intent_id, user_id, wallet_account_id, amount::text, currency, status, client_secret, created_at`,
      [
        id,
        providerIntentId,
        input.userId,
        input.walletAccountId,
        formatMoneyFixed4(amountScaled),
        input.currency,
        clientSecret,
        input.idempotencyKey ?? null,
      ]
    );

    await this.audit.record({
      actorUserId: input.userId,
      actorRole: input.userRole,
      action: 'PAYMENT_INTENT_CREATED',
      resourceType: 'payment_intent',
      resourceId: id,
      requestId: input.requestId,
      outcome: 'SUCCESS',
      details: { providerIntentId, amount: formatMoney2(amountScaled) },
    });

    return inserted.rows[0];
  }

  async confirmPaymentIntent(input: {
    intentId: string;
    userId: string;
    userRole: string;
    simulateFailure?: boolean;
    requestId?: string;
  }) {
    return this.db.withTransaction(async (tx) => {
      const res = await tx.query<{
        id: string;
        provider_intent_id: string;
        user_id: string;
        wallet_account_id: string;
        amount: string;
        currency: string;
        status: string;
        transaction_id: string | null;
      }>(`SELECT * FROM payment_intents WHERE id = $1 FOR UPDATE`, [input.intentId]);
      const pi = res.rows[0];
      if (!pi) throw new NotFoundError('Payment intent not found');
      if (pi.user_id !== input.userId && input.userRole === 'customer') {
        throw new ForbiddenError('Cannot confirm another user payment intent');
      }
      if (pi.status === 'SUCCEEDED') {
        return { paymentIntent: pi, alreadyConfirmed: true };
      }
      if (pi.status !== 'REQUIRES_CONFIRMATION' && pi.status !== 'PROCESSING') {
        throw new UnprocessableError('ERR_INVALID_PI_STATE', `Payment intent is ${pi.status}`);
      }

      if (input.simulateFailure) {
        await tx.query(
          `UPDATE payment_intents SET status = 'FAILED', failure_code = 'SIMULATED_CARD_DECLINED', updated_at = NOW() WHERE id = $1`,
          [pi.id]
        );
        await tx.query(
          `INSERT INTO settlements (id, payment_intent_id, gross_amount, provider_fee, net_amount, currency, status)
           VALUES ($1, $2, $3::numeric, 0, 0, $4, 'FAILED')`,
          [crypto.randomUUID(), pi.id, pi.amount, pi.currency]
        );
        return { paymentIntent: { ...pi, status: 'FAILED', failure_code: 'SIMULATED_CARD_DECLINED' } };
      }

      const treasury = await this.ledger.getSystemAccount(tx, 'SYS_TREASURY_USD');
      const locked = await this.ledger.lockAccountsOrdered(tx, [treasury.id, pi.wallet_account_id]);
      const amountScaled = parseMoney(pi.amount);
      const txId = crypto.randomUUID();
      const ref = `PAY-${Date.now()}-${txId.slice(0, 6).toUpperCase()}`;

      await tx.query(
        `INSERT INTO transactions (id, reference_code, type, status, source_account_id, destination_account_id, amount, fee_amount, currency, description, initiated_by, settled_at)
         VALUES ($1, $2, 'PAYMENT_INTENT', 'SETTLED', $3, $4, $5::numeric, 0, $6, $7, $8, NOW())`,
        [
          txId,
          ref,
          treasury.id,
          pi.wallet_account_id,
          formatMoneyFixed4(amountScaled),
          pi.currency,
          `SimulatedPay deposit ${pi.provider_intent_id}`,
          pi.user_id,
        ]
      );

      await this.ledger.postBalancedEntries(tx, {
        transactionId: txId,
        currency: pi.currency,
        lockedAccounts: locked,
        legs: [
          {
            accountId: treasury.id,
            entryType: 'DEBIT',
            amountScaled,
            currency: pi.currency,
            description: `SimulatedPay funding ${pi.provider_intent_id}`,
          },
          {
            accountId: pi.wallet_account_id,
            entryType: 'CREDIT',
            amountScaled,
            currency: pi.currency,
            description: `Wallet credit from ${pi.provider_intent_id}`,
          },
        ],
      });

      await tx.query(
        `UPDATE payment_intents SET status = 'SUCCEEDED', transaction_id = $1, updated_at = NOW() WHERE id = $2`,
        [txId, pi.id]
      );

      await tx.query(
        `INSERT INTO settlements (id, payment_intent_id, transaction_id, gross_amount, provider_fee, net_amount, currency, status, settled_at)
         VALUES ($1, $2, $3, $4::numeric, 0, $4::numeric, $5, 'SETTLED', NOW())`,
        [crypto.randomUUID(), pi.id, txId, formatMoneyFixed4(amountScaled), pi.currency]
      );

      await this.notifications.sendSandbox(
        {
          userId: pi.user_id,
          channel: 'EMAIL_SANDBOX',
          recipient: `user-${pi.user_id}@fincore.sim`,
          subject: `Payment Intent Succeeded (${ref})`,
          body: `Your SimulatedPay deposit of $${formatMoney2(amountScaled)} has settled into your wallet.`,
        },
        tx
      );

      metrics.increment('payment_intents_succeeded');
      return {
        paymentIntent: { ...pi, status: 'SUCCEEDED', transaction_id: txId },
        transactionReference: ref,
      };
    });
  }

  async processWebhook(input: {
    timestampHeader: string;
    signatureHeader: string;
    rawBody: string;
    payload: {
      eventId: string;
      eventType: 'payment_intent.succeeded' | 'payment_intent.failed' | 'settlement.reported';
      providerIntentId: string;
      amount: string;
      currency?: string;
    };
    requestId?: string;
  }) {
    const sigCheck = verifyWebhookSignature(
      input.timestampHeader,
      input.rawBody,
      input.signatureHeader,
      this.cfg.WEBHOOK_SIGNING_SECRET,
      this.cfg.WEBHOOK_TOLERANCE_SECONDS
    );

    if (!sigCheck.valid) {
      metrics.increment('webhooks_rejected');
      await this.audit.record({
        action: 'WEBHOOK_SIGNATURE_REJECTED',
        resourceType: 'provider_event',
        resourceId: input.payload?.eventId ?? 'unknown',
        requestId: input.requestId,
        outcome: 'DENIED',
        details: { reason: sigCheck.reason },
      });
      throw new UnauthorizedError(sigCheck.reason ?? 'Invalid webhook signature', 'ERR_INVALID_WEBHOOK_SIG');
    }

    // Check deduplication on unique provider_event_id
    const dupCheck = await this.db.query<{ id: string; processing_status: string }>(
      `SELECT id, processing_status FROM provider_events WHERE provider_event_id = $1`,
      [input.payload.eventId]
    );
    if (dupCheck.rows[0]) {
      metrics.increment('webhooks_deduplicated');
      return {
        deduplicated: true,
        providerEventId: input.payload.eventId,
        status: 'DUPLICATE_IGNORED',
      };
    }

    return this.db.withTransaction(async (tx) => {
      const evtDbId = crypto.randomUUID();
      await tx.query(
        `INSERT INTO provider_events (id, provider, provider_event_id, event_type, payload, signature_valid, processing_status, processed_at)
         VALUES ($1, 'SIMULATED_PAY', $2, $3, $4::jsonb, TRUE, 'PROCESSED', NOW())`,
        [evtDbId, input.payload.eventId, input.payload.eventType, JSON.stringify(input.payload)]
      );

      const piRes = await tx.query<{
        id: string;
        provider_intent_id: string;
        user_id: string;
        wallet_account_id: string;
        amount: string;
        currency: string;
        status: string;
        transaction_id: string | null;
      }>(
        `SELECT id, provider_intent_id, user_id, wallet_account_id, amount::text, currency, status, transaction_id
         FROM payment_intents WHERE provider_intent_id = $1 FOR UPDATE`,
        [input.payload.providerIntentId]
      );
      const pi = piRes.rows[0];
      if (!pi) {
        await tx.query(
          `UPDATE provider_events SET processing_status = 'FAILED', error_message = 'Unknown providerIntentId' WHERE id = $1`,
          [evtDbId]
        );
        return { deduplicated: false, providerEventId: input.payload.eventId, status: 'ORPHAN_EVENT_RECORDED' };
      }

      const webhookAmt = parseMoney(input.payload.amount);
      const expectedAmt = parseMoney(pi.amount);

      if (input.payload.eventType === 'payment_intent.succeeded') {
        if (webhookAmt !== expectedAmt) {
          // Flag mismatch for reconciliation rather than silently crediting wrong amount!
          await tx.query(
            `INSERT INTO settlements (id, payment_intent_id, provider_event_id, gross_amount, provider_fee, net_amount, currency, status)
             VALUES ($1, $2, $3, $4::numeric, 0, $4::numeric, $5, 'MISMATCHED')`,
            [crypto.randomUUID(), pi.id, input.payload.eventId, formatMoneyFixed4(webhookAmt), pi.currency]
          );
          return {
            deduplicated: false,
            providerEventId: input.payload.eventId,
            status: 'MISMATCH_FLAGGED',
            expectedAmount: formatMoney2(expectedAmt),
            providerAmount: formatMoney2(webhookAmt),
          };
        }

        if (pi.status !== 'SUCCEEDED') {
          const treasury = await this.ledger.getSystemAccount(tx, 'SYS_TREASURY_USD');
          const locked = await this.ledger.lockAccountsOrdered(tx, [treasury.id, pi.wallet_account_id]);
          const txId = crypto.randomUUID();
          const ref = `WHK-${Date.now()}-${txId.slice(0, 6).toUpperCase()}`;

          await tx.query(
            `INSERT INTO transactions (id, reference_code, type, status, source_account_id, destination_account_id, amount, fee_amount, currency, description, initiated_by, settled_at)
             VALUES ($1, $2, 'PAYMENT_INTENT', 'SETTLED', $3, $4, $5::numeric, 0, $6, $7, $8, NOW())`,
            [
              txId,
              ref,
              treasury.id,
              pi.wallet_account_id,
              formatMoneyFixed4(webhookAmt),
              pi.currency,
              `Webhook settled ${pi.provider_intent_id}`,
              pi.user_id,
            ]
          );

          await this.ledger.postBalancedEntries(tx, {
            transactionId: txId,
            currency: pi.currency,
            lockedAccounts: locked,
            legs: [
              { accountId: treasury.id, entryType: 'DEBIT', amountScaled: webhookAmt, description: `Webhook funding ${input.payload.eventId}` },
              { accountId: pi.wallet_account_id, entryType: 'CREDIT', amountScaled: webhookAmt, description: `Webhook wallet credit ${input.payload.eventId}` },
            ],
          });

          await tx.query(
            `UPDATE payment_intents SET status = 'SUCCEEDED', transaction_id = $1, updated_at = NOW() WHERE id = $2`,
            [txId, pi.id]
          );
          await tx.query(
            `INSERT INTO settlements (id, payment_intent_id, transaction_id, provider_event_id, gross_amount, provider_fee, net_amount, currency, status, settled_at)
             VALUES ($1, $2, $3, $4, $5::numeric, 0, $5::numeric, $6, 'SETTLED', NOW())`,
            [crypto.randomUUID(), pi.id, txId, input.payload.eventId, formatMoneyFixed4(webhookAmt), pi.currency]
          );
        } else {
          await tx.query(
            `UPDATE settlements SET provider_event_id = COALESCE(provider_event_id, $1) WHERE payment_intent_id = $2`,
            [input.payload.eventId, pi.id]
          );
        }
      } else if (input.payload.eventType === 'payment_intent.failed') {
        await tx.query(
          `UPDATE payment_intents SET status = 'FAILED', failure_code = 'PROVIDER_WEBHOOK_FAILED', updated_at = NOW() WHERE id = $1`,
          [pi.id]
        );
      }

      metrics.increment('webhooks_processed');
      return { deduplicated: false, providerEventId: input.payload.eventId, status: 'PROCESSED' };
    });
  }

  signTestWebhook(payload: unknown): { timestamp: string; signature: string; rawBody: string } {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const rawBody = JSON.stringify(payload);
    const signature = `v1=${signWebhookPayload(timestamp, rawBody, this.cfg.WEBHOOK_SIGNING_SECRET)}`;
    return { timestamp, signature, rawBody };
  }
}
