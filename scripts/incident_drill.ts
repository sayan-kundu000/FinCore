import crypto from 'node:crypto';
import request from 'supertest';
import { loadConfig } from '../services/api/src/config/env.js';
import { createDbClient } from '../services/api/src/db/client.js';
import { runMigrations } from '../services/api/src/db/migrate.js';
import { SEED_IDS, seedDatabase } from '../services/api/src/db/seed.js';
import { createApp } from '../services/api/src/app.js';
import { signWebhookPayload } from '../services/api/src/utils/crypto.js';

async function runIncidentDrill() {
  const cfg = loadConfig({
    NODE_ENV: 'test',
    APP_ENV: 'test',
    DB_DRIVER: 'pglite',
    PGLITE_DATA_DIR: 'memory://',
    REDIS_MODE: 'memory',
    ANALYTICS_SERVICE_URL: 'http://127.0.0.1:59999',
    ANALYTICS_TIMEOUT_MS: '250',
    WEBHOOK_SIGNING_SECRET: 'incident-drill-secret-2026',
  });

  const db = createDbClient(cfg);
  await runMigrations(db);
  await seedDatabase(db);
  const { app, ledger, jobs } = createApp(db, cfg);
  await jobs.init();

  const aliceLogin = await request(app).post('/api/v1/auth/login').send({ email: 'alice@fincore.sim', password: 'FinCoreDemo!2026' });
  const opsLogin = await request(app).post('/api/v1/auth/login').send({ email: 'ops@fincore.sim', password: 'FinCoreDemo!2026' });
  const aliceToken = aliceLogin.body.data.accessToken as string;
  const opsToken = opsLogin.body.data.accessToken as string;

  // Incident 1: Duplicate payment webhook
  const pi1 = await request(app)
    .post('/api/v1/payment-intents')
    .set('Authorization', `Bearer ${aliceToken}`)
    .send({ walletAccountId: SEED_IDS.ACC_ALICE_USD, amount: '120.00', currency: 'USD' });
  const p1 = {
    eventId: 'evt_inc_dup_001',
    eventType: 'payment_intent.succeeded',
    providerIntentId: pi1.body.data.paymentIntent.provider_intent_id,
    amount: '120.00',
    currency: 'USD',
  };
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = `v1=${signWebhookPayload(ts, JSON.stringify(p1), cfg.WEBHOOK_SIGNING_SECRET)}`;
  await request(app).post('/api/v1/webhooks/simulated-pay').set('x-webhook-timestamp', ts).set('x-webhook-signature', sig).send(p1);
  const dupResp = await request(app).post('/api/v1/webhooks/simulated-pay').set('x-webhook-timestamp', ts).set('x-webhook-signature', sig).send(p1);

  // Incident 2: Mismatched settlement + Reconciliation run
  const pi2 = await request(app)
    .post('/api/v1/payment-intents')
    .set('Authorization', `Bearer ${aliceToken}`)
    .send({ walletAccountId: SEED_IDS.ACC_ALICE_USD, amount: '300.00', currency: 'USD' });
  const p2 = {
    eventId: 'evt_inc_mismatch_002',
    eventType: 'payment_intent.succeeded',
    providerIntentId: pi2.body.data.paymentIntent.provider_intent_id,
    amount: '285.00',
    currency: 'USD',
  };
  const sig2 = `v1=${signWebhookPayload(ts, JSON.stringify(p2), cfg.WEBHOOK_SIGNING_SECRET)}`;
  const mismatchWh = await request(app).post('/api/v1/webhooks/simulated-pay').set('x-webhook-timestamp', ts).set('x-webhook-signature', sig2).send(p2);
  const recon = await request(app).post('/api/v1/reconciliation/run').set('Authorization', `Bearer ${opsToken}`);

  // Incident 3: Unbalanced ledger write attempt blocked by PostgreSQL constraint trigger
  let unbalancedBlocked = false;
  try {
    await db.withTransaction(async (tx) => {
      const badId = crypto.randomUUID();
      await tx.query(
        `INSERT INTO transactions (id, reference_code, type, status, source_account_id, destination_account_id, amount, fee_amount, currency)
         VALUES ($1, $2, 'TRANSFER', 'SETTLED', $3, $4, 50, 0, 'USD')`,
        [badId, `INC-${badId.slice(0, 6)}`, SEED_IDS.ACC_ALICE_USD, SEED_IDS.ACC_BOB_USD]
      );
      await tx.query(
        `INSERT INTO ledger_entries (id, transaction_id, account_id, entry_type, amount, currency, running_balance, description)
         VALUES ($1, $2, $3, 'DEBIT', 50, 'USD', 0, 'Unbalanced incident test')`,
        [crypto.randomUUID(), badId, SEED_IDS.ACC_ALICE_USD]
      );
    });
  } catch (err) {
    unbalancedBlocked = String(err).toLowerCase().includes('invariant violation');
  }

  // Incident 4: Analytics outage & Failed Job DLQ recovery
  const readinessWhileDown = await request(app).get('/ready');
  await jobs.enqueue({ jobType: 'RISK_RECHECK', idempotencyKey: 'dlq-test-1', data: { userId: SEED_IDS.USER_ALICE }, simulateError: true });
  const failedList = await request(app).get('/api/v1/ops/jobs/failed').set('Authorization', `Bearer ${opsToken}`);
  const failedId = failedList.body.data.failedJobs[0].id as string;
  const recovered = await request(app).post(`/api/v1/ops/jobs/failed/${failedId}/retry`).set('Authorization', `Bearer ${opsToken}`);

  // Incident 5: Suspicious velocity alert generation & analyst triage
  const alertCreated = await request(app).post('/api/v1/risk/simulate-velocity-alert').set('Authorization', `Bearer ${opsToken}`);
  const alertUpdated = await request(app)
    .patch(`/api/v1/risk/alerts/${alertCreated.body.data.alert.id}`)
    .set('Authorization', `Bearer ${opsToken}`)
    .send({ status: 'ESCALATED', reviewNotes: 'Incident drill confirmed rapid burst pattern.' });

  const invariant = await ledger.verifyGlobalInvariant();
  await jobs.close();
  await db.close();

  const report = {
    incident1_duplicateWebhookDeduplicated: dupResp.body.data.deduplicated,
    incident2_mismatchStatus: mismatchWh.body.data.status,
    incident2_reconciliationDiscrepancies: recon.body.data.mismatchCount,
    incident3_unbalancedWriteBlockedByTrigger: unbalancedBlocked,
    incident4_readinessDegradedStatus: readinessWhileDown.body.dependencies.analyticsService,
    incident4_failedJobRecovered: recovered.body.data.resolved,
    incident5_velocityAlertTriaged: alertUpdated.body.data.alert.status,
    finalLedgerBalanced: invariant.balanced,
  };

  console.log(JSON.stringify(report, null, 2));
}

runIncidentDrill().catch((err) => {
  console.error(err);
  process.exit(1);
});
