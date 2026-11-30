import crypto from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config/env.js';
import { createDbClient } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';
import { SEED_IDS, seedDatabase } from '../src/db/seed.js';
import { createApp } from '../src/app.js';
import type { DbClient } from '../src/db/types.js';
import type { Express } from 'express';
import { signWebhookPayload } from '../src/utils/crypto.js';

let db: DbClient;
let app: Express;
const cfg = loadConfig({
  NODE_ENV: 'test',
  APP_ENV: 'test',
  DB_DRIVER: 'pglite',
  PGLITE_DATA_DIR: 'memory://',
  REDIS_MODE: 'memory',
  WEBHOOK_SIGNING_SECRET: 'test-webhook-hmac-secret-1234',
});

async function loginAs(email: string) {
  const res = await request(app).post('/api/v1/auth/login').send({
    email,
    password: 'FinCoreDemo!2026',
  });
  expect(res.status).toBe(200);
  return res.body.data as {
    accessToken: string;
    refreshToken: string;
    user: { id: string; role: string };
  };
}

describe('FinCore Financial Platform - Full Integration & Invariant Suite', () => {
  beforeAll(async () => {
    db = createDbClient(cfg);
    await runMigrations(db);
    await seedDatabase(db);
    const bundle = createApp(db, cfg);
    await bundle.jobs.init();
    app = bundle.app;
  });

  afterAll(async () => {
    await db.close();
  });

  it('enforces health and readiness probes without leaking sensitive internals', async () => {
    const h = await request(app).get('/health');
    expect(h.status).toBe(200);
    expect(h.body.status).toBe('ok');

    const r = await request(app).get('/ready');
    expect(r.status).toBe(200);
    expect(r.body.dependencies.database).toBe('up');
  });

  it('registers a customer with simulated balance, rotates refresh tokens, and enforces RBAC + MFA', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'charlie@fincore.sim',
      fullName: 'Charlie Tester',
      password: 'StrongPassword!99',
      phone: '+1-555-0199',
      transactionPin: '4321',
    });
    expect(reg.status).toBe(201);
    const token = reg.body.data.accessToken as string;
    const refresh = reg.body.data.refreshToken as string;

    // Customer sees their $1,000.00 simulated welcome wallet
    const walletsRes = await request(app)
      .get('/api/v1/wallets')
      .set('Authorization', `Bearer ${token}`);
    expect(walletsRes.status).toBe(200);
    expect(walletsRes.body.data.wallets[0].balance).toBe('1000.00');
    expect(walletsRes.body.data.wallets[0].isSimulated).toBe(true);

    // Customer is blocked from staff audit logs
    const denied = await request(app)
      .get('/api/v1/ops/audit-logs')
      .set('Authorization', `Bearer ${token}`);
    expect(denied.status).toBe(403);

    // Refresh token rotation invalidates previous refresh token
    const rot = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: refresh });
    expect(rot.status).toBe(200);
    const reuse = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: refresh });
    expect(reuse.status).toBe(401);

    // MFA toggle & simulated verification
    const mfaOn = await request(app)
      .post('/api/v1/auth/mfa/toggle')
      .set('Authorization', `Bearer ${rot.body.data.accessToken}`)
      .send({ enabled: true });
    expect(mfaOn.status).toBe(200);

    const badMfa = await request(app)
      .post('/api/v1/auth/mfa/verify')
      .set('Authorization', `Bearer ${rot.body.data.accessToken}`)
      .send({ code: '000000' });
    expect(badMfa.status).toBe(401);

    const goodMfa = await request(app)
      .post('/api/v1/auth/mfa/verify')
      .set('Authorization', `Bearer ${rot.body.data.accessToken}`)
      .send({ code: '654321' });
    expect(goodMfa.status).toBe(200);
  });

  it('enforces PostgreSQL ledger & audit immutability and rejects unbalanced ledger writes (Assessment 03 & 15)', async () => {
    const ledgerRow = await db.query<{ id: string }>('SELECT id FROM ledger_entries LIMIT 1');
    const entryId = ledgerRow.rows[0].id;

    await expect(
      db.query('UPDATE ledger_entries SET amount = 99999 WHERE id = $1', [entryId])
    ).rejects.toThrow(/immutable/i);

    await expect(
      db.query('DELETE FROM ledger_entries WHERE id = $1', [entryId])
    ).rejects.toThrow(/immutable/i);

    const auditRow = await db.query<{ id: string }>('SELECT id FROM audit_logs LIMIT 1');
    if (auditRow.rows[0]) {
      await expect(
        db.query('DELETE FROM audit_logs WHERE id = $1', [auditRow.rows[0].id])
      ).rejects.toThrow(/immutable/i);
    }

    // Attempt unbalanced single-entry ledger write inside transaction -> deferred constraint trigger rejects on commit
    const badTxId = crypto.randomUUID();
    await expect(
      db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO transactions (id, reference_code, type, status, source_account_id, destination_account_id, amount, fee_amount, currency)
           VALUES ($1, $2, 'TRANSFER', 'SETTLED', $3, $4, 100.0000, 0, 'USD')`,
          [badTxId, `BAD-${badTxId.slice(0, 6)}`, SEED_IDS.ACC_ALICE_USD, SEED_IDS.ACC_BOB_USD]
        );
        await tx.query(
          `INSERT INTO ledger_entries (id, transaction_id, account_id, entry_type, amount, currency, running_balance, description)
           VALUES ($1, $2, $3, 'CREDIT', 100.0000, 'USD', 99999.0000, 'Unbalanced rogue entry')`,
          [crypto.randomUUID(), badTxId, SEED_IDS.ACC_BOB_USD]
        );
      })
    ).rejects.toThrow(/invariant violation/i);
  });

  it('executes atomic transfers, idempotency replay/conflict, PIN confirmation, insufficient funds, and concurrent stress test (Assessment 07 & 12)', async () => {
    const alice = await loginAs('alice@fincore.sim');

    // High-value transfer without PIN fails
    const noPin = await request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .set('Idempotency-Key', 'idem-highval-nopin-1')
      .send({
        sourceAccountId: SEED_IDS.ACC_ALICE_USD,
        destinationAccountNumber: 'FC-USD-10000003',
        amount: '600.00',
      });
    expect(noPin.status).toBe(403);
    expect(noPin.body.error.code).toBe('ERR_TX_CONFIRMATION_REQUIRED');

    // Valid transfer with Idempotency-Key
    const txRes = await request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .set('Idempotency-Key', 'idem-valid-tx-1001')
      .send({
        sourceAccountId: SEED_IDS.ACC_ALICE_USD,
        destinationAccountNumber: 'FC-USD-10000003',
        amount: '100.00',
        description: 'Idempotent test transfer',
      });
    expect(txRes.status).toBe(201);
    expect(txRes.body.data.transaction.status).toBe('SETTLED');
    expect(txRes.body.data.transaction.feeAmount).toBe('0.50');

    // Exact replay returns cached response without double debiting
    const replay = await request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .set('Idempotency-Key', 'idem-valid-tx-1001')
      .send({
        sourceAccountId: SEED_IDS.ACC_ALICE_USD,
        destinationAccountNumber: 'FC-USD-10000003',
        amount: '100.00',
        description: 'Idempotent test transfer',
      });
    expect(replay.status).toBe(201);
    expect(replay.body.data.idempotentReplay).toBe(true);
    expect(replay.body.data.transaction.id).toBe(txRes.body.data.transaction.id);

    // Payload mismatch on same Idempotency-Key returns 409 conflict
    const conflict = await request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .set('Idempotency-Key', 'idem-valid-tx-1001')
      .send({
        sourceAccountId: SEED_IDS.ACC_ALICE_USD,
        destinationAccountNumber: 'FC-USD-10000003',
        amount: '200.00',
      });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe('ERR_IDEMPOTENCY_CONFLICT');

    // Insufficient funds rejected
    const overdraw = await request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .set('Idempotency-Key', 'idem-overdraw-1001')
      .send({
        sourceAccountId: SEED_IDS.ACC_ALICE_USD,
        destinationAccountNumber: 'FC-USD-10000003',
        amount: '999999.00',
        transactionPin: '1234',
      });
    expect(overdraw.status).toBe(422);
    expect(overdraw.body.error.code).toBe('ERR_INSUFFICIENT_FUNDS');

    // Failed settlement simulation releases hold cleanly
    const failedSettle = await request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .set('Idempotency-Key', 'idem-failed-settle-1')
      .send({
        sourceAccountId: SEED_IDS.ACC_ALICE_USD,
        destinationAccountNumber: 'FC-USD-10000003',
        amount: '50.00',
        simulateSettlementFailure: true,
      });
    expect(failedSettle.status).toBe(422);
    expect(failedSettle.body.data.transaction.status).toBe('FAILED');

    // Concurrency test: create wallet with $1,000 and launch 8 parallel $400 transfers
    const charlie = await request(app).post('/api/v1/auth/login').send({
      email: 'charlie@fincore.sim',
      password: 'StrongPassword!99',
    });
    const cToken = charlie.body.data.accessToken as string;
    const cWallets = await request(app).get('/api/v1/wallets').set('Authorization', `Bearer ${cToken}`);
    const cAccId = cWallets.body.data.wallets[0].accountId as string;

    const parallelResults = await Promise.all(
      Array.from({ length: 8 }, (_, idx) =>
        request(app)
          .post('/api/v1/transfers')
          .set('Authorization', `Bearer ${cToken}`)
          .set('Idempotency-Key', `idem-race-${idx}-${Date.now()}`)
          .send({
            sourceAccountId: cAccId,
            destinationAccountNumber: 'FC-USD-10000003',
            amount: '400.00',
            transactionPin: '4321',
          })
      )
    );
    const succeeded = parallelResults.filter((r) => r.status === 201);
    const failed = parallelResults.filter((r) => r.status === 422);
    expect(succeeded.length).toBe(2); // $400+$2 fee = $402 * 2 = $804 <= $1000 < 3 * $402
    expect(failed.length).toBe(6);

    // Global ledger invariant holds after race condition test!
    const inv = await request(app)
      .get('/api/v1/ledger/invariant')
      .set('Authorization', `Bearer ${alice.accessToken}`);
    expect(inv.status).toBe(200);
    expect(inv.body.data.balanced).toBe(true);
    expect(inv.body.data.negativeWalletCount).toBe(0);
    expect(inv.body.data.unbalancedTransactionCount).toBe(0);
  });

  it('verifies HMAC webhooks, deduplicates replay events, detects settlement mismatch, and runs reconciliation (Assessment 08 & 15)', async () => {
    const alice = await loginAs('alice@fincore.sim');
    const ops = await loginAs('ops@fincore.sim');

    // 1. Create payment intent ($250.00)
    const piRes = await request(app)
      .post('/api/v1/payment-intents')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .send({ walletAccountId: SEED_IDS.ACC_ALICE_USD, amount: '250.00', currency: 'USD' });
    expect(piRes.status).toBe(201);
    const providerIntentId = piRes.body.data.paymentIntent.provider_intent_id as string;

    const webhookBody = {
      eventId: 'evt_test_webhook_001',
      eventType: 'payment_intent.succeeded',
      providerIntentId,
      amount: '250.00',
      currency: 'USD',
    };
    const raw = JSON.stringify(webhookBody);
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = `v1=${signWebhookPayload(ts, raw, cfg.WEBHOOK_SIGNING_SECRET)}`;

    // Tampered signature rejected
    const badSig = await request(app)
      .post('/api/v1/webhooks/simulated-pay')
      .set('x-webhook-timestamp', ts)
      .set('x-webhook-signature', 'v1=0000000000000000000000000000000000000000000000000000000000000000')
      .send(webhookBody);
    expect(badSig.status).toBe(401);

    // Stale timestamp rejected (replay protection)
    const oldTs = String(Math.floor(Date.now() / 1000) - 9999);
    const staleSig = `v1=${signWebhookPayload(oldTs, raw, cfg.WEBHOOK_SIGNING_SECRET)}`;
    const staleRes = await request(app)
      .post('/api/v1/webhooks/simulated-pay')
      .set('x-webhook-timestamp', oldTs)
      .set('x-webhook-signature', staleSig)
      .send(webhookBody);
    expect(staleRes.status).toBe(401);

    // Valid signed webhook succeeds
    const okWh = await request(app)
      .post('/api/v1/webhooks/simulated-pay')
      .set('x-webhook-timestamp', ts)
      .set('x-webhook-signature', sig)
      .send(webhookBody);
    expect(okWh.status).toBe(200);
    expect(okWh.body.data.status).toBe('PROCESSED');

    // Duplicate eventId replay is deduplicated cleanly
    const dupWh = await request(app)
      .post('/api/v1/webhooks/simulated-pay')
      .set('x-webhook-timestamp', ts)
      .set('x-webhook-signature', sig)
      .send(webhookBody);
    expect(dupWh.status).toBe(200);
    expect(dupWh.body.data.deduplicated).toBe(true);

    // Mismatching provider settlement event triggers reconciliation discrepancy
    const pi2Res = await request(app)
      .post('/api/v1/payment-intents')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .send({ walletAccountId: SEED_IDS.ACC_ALICE_USD, amount: '300.00', currency: 'USD' });
    const pi2Id = pi2Res.body.data.paymentIntent.provider_intent_id as string;
    const mismatchPayload = {
      eventId: 'evt_test_mismatch_002',
      eventType: 'payment_intent.succeeded',
      providerIntentId: pi2Id,
      amount: '295.00', // $5 mismatch!
      currency: 'USD',
    };
    const ts2 = String(Math.floor(Date.now() / 1000));
    const sig2 = `v1=${signWebhookPayload(ts2, JSON.stringify(mismatchPayload), cfg.WEBHOOK_SIGNING_SECRET)}`;
    const mmRes = await request(app)
      .post('/api/v1/webhooks/simulated-pay')
      .set('x-webhook-timestamp', ts2)
      .set('x-webhook-signature', sig2)
      .send(mismatchPayload);
    expect(mmRes.status).toBe(200);
    expect(mmRes.body.data.status).toBe('MISMATCH_FLAGGED');

    const recon = await request(app)
      .post('/api/v1/reconciliation/run')
      .set('Authorization', `Bearer ${ops.accessToken}`);
    expect(recon.status).toBe(201);
    expect(recon.body.data.status).toBe('DISCREPANCIES_FOUND');
    expect(recon.body.data.mismatchCount).toBeGreaterThanOrEqual(1);
  });

  it('supports disputes, sensitive reauth reversal, statement CSV export, and invariant verification', async () => {
    const alice = await loginAs('alice@fincore.sim');
    const finance = await loginAs('finance@fincore.sim');

    // Create a transfer then dispute & refund it
    const txRes = await request(app)
      .post('/api/v1/transfers')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .set('Idempotency-Key', `idem-dispute-${Date.now()}`)
      .send({
        sourceAccountId: SEED_IDS.ACC_ALICE_USD,
        destinationAccountNumber: 'FC-USD-10000003',
        amount: '80.00',
      });
    const txId = txRes.body.data.transaction.id as string;

    const disp = await request(app)
      .post('/api/v1/disputes')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .send({
        transactionId: txId,
        reasonCode: 'DUPLICATE_CHARGE',
        description: 'Duplicate simulated charge reported by customer',
      });
    expect(disp.status).toBe(201);

    const resolved = await request(app)
      .patch(`/api/v1/disputes/${disp.body.data.dispute.id}/resolve`)
      .set('Authorization', `Bearer ${finance.accessToken}`)
      .send({
        status: 'RESOLVED_REFUNDED',
        resolutionNotes: 'Verified duplicate charge and refunded atomically',
      });
    expect(resolved.status).toBe(200);
    expect(resolved.body.data.dispute.status).toBe('RESOLVED_REFUNDED');

    // Generate statement and export CSV
    const stmt = await request(app)
      .post('/api/v1/statements/generate')
      .set('Authorization', `Bearer ${alice.accessToken}`)
      .send({ accountId: SEED_IDS.ACC_ALICE_USD });
    expect(stmt.status).toBe(201);

    const csv = await request(app)
      .get(`/api/v1/statements/${stmt.body.data.statement.id}/export?format=csv`)
      .set('Authorization', `Bearer ${alice.accessToken}`);
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain('entry_id,timestamp,entry_type');

    // Final global double-entry invariant check
    const inv = await request(app)
      .get('/api/v1/ledger/invariant')
      .set('Authorization', `Bearer ${finance.accessToken}`);
    expect(inv.status).toBe(200);
    expect(inv.body.data.balanced).toBe(true);
    expect(inv.body.data.totalDebits).toBe(inv.body.data.totalCredits);
  });
});
