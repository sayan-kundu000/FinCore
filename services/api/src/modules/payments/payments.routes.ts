import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { DbClient } from '../../db/types.js';
import { PaymentsService } from './payments.service.js';
import { sendSuccess } from '../../middleware/errorHandler.js';
import type { UserRole } from '../../middleware/auth.js';

const CreateIntentSchema = z.object({
  walletAccountId: z.string().uuid(),
  amount: z.union([z.string(), z.number()]).transform((v) => String(v)),
  currency: z.enum(['USD', 'EUR', 'GBP']).default('USD'),
});

const ConfirmIntentSchema = z.object({
  simulateFailure: z.boolean().optional(),
});

const WebhookSchema = z.object({
  eventId: z.string().min(4),
  eventType: z.enum(['payment_intent.succeeded', 'payment_intent.failed', 'settlement.reported']),
  providerIntentId: z.string().min(4),
  amount: z.union([z.string(), z.number()]).transform((v) => String(v)),
  currency: z.string().length(3).optional(),
});

export function createPaymentsRouter(
  db: DbClient,
  paymentsService: PaymentsService,
  authenticate: RequestHandler,
  requireRole: (...roles: UserRole[]) => RequestHandler
): Router {
  const router = Router();

  router.get('/payment-intents', authenticate, async (req, res, next) => {
    try {
      const isStaff = req.auth!.role !== 'customer';
      const rows = isStaff
        ? await db.query(
            `SELECT id, provider, provider_intent_id, user_id, wallet_account_id, transaction_id, amount::text, currency, status, failure_code, created_at
             FROM payment_intents ORDER BY created_at DESC LIMIT 50`
          )
        : await db.query(
            `SELECT id, provider, provider_intent_id, user_id, wallet_account_id, transaction_id, amount::text, currency, status, failure_code, created_at
             FROM payment_intents WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
            [req.auth!.userId]
          );
      sendSuccess(req, res, { paymentIntents: rows.rows });
    } catch (err) {
      next(err);
    }
  });

  router.post('/payment-intents', authenticate, async (req, res, next) => {
    try {
      const body = CreateIntentSchema.parse(req.body);
      const pi = await paymentsService.createPaymentIntent({
        ...body,
        userId: req.auth!.userId,
        userRole: req.auth!.role,
        idempotencyKey: req.header('idempotency-key'),
        requestId: req.requestId,
      });
      sendSuccess(req, res, { paymentIntent: pi }, 201);
    } catch (err) {
      next(err);
    }
  });

  router.post('/payment-intents/:id/confirm', authenticate, async (req, res, next) => {
    try {
      const body = ConfirmIntentSchema.parse(req.body ?? {});
      const result = await paymentsService.confirmPaymentIntent({
        intentId: String(req.params.id),
        userId: req.auth!.userId,
        userRole: req.auth!.role,
        simulateFailure: body.simulateFailure,
        requestId: req.requestId,
      });
      sendSuccess(req, res, result, 200);
    } catch (err) {
      next(err);
    }
  });

  router.post('/webhooks/simulated-pay', async (req, res, next) => {
    try {
      const payload = WebhookSchema.parse(req.body);
      const timestampHeader = req.header('x-webhook-timestamp') ?? '';
      const signatureHeader = req.header('x-webhook-signature') ?? '';
      const rawBody = req.rawBody ?? JSON.stringify(req.body);

      const result = await paymentsService.processWebhook({
        timestampHeader,
        signatureHeader,
        rawBody,
        payload,
        requestId: req.requestId,
      });
      sendSuccess(req, res, result, 200);
    } catch (err) {
      next(err);
    }
  });

  router.post('/webhooks/simulate-signed', authenticate, async (req, res, next) => {
    try {
      const payload = WebhookSchema.parse(req.body);
      const signed = paymentsService.signTestWebhook(payload);
      const result = await paymentsService.processWebhook({
        timestampHeader: signed.timestamp,
        signatureHeader: signed.signature,
        rawBody: signed.rawBody,
        payload,
        requestId: req.requestId,
      });
      sendSuccess(req, res, { ...result, signedHeaders: { timestamp: signed.timestamp, signature: signed.signature } }, 200);
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/webhooks/events',
    authenticate,
    requireRole('operations_analyst', 'finance_admin', 'platform_admin', 'support_agent'),
    async (req, res, next) => {
      try {
        const resEvents = await db.query(
          `SELECT id, provider, provider_event_id, event_type, signature_valid, processing_status, error_message, payload, received_at, processed_at
           FROM provider_events ORDER BY received_at DESC LIMIT 50`
        );
        sendSuccess(req, res, { events: resEvents.rows });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
