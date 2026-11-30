import request from 'supertest';
import { loadConfig } from '../services/api/src/config/env.js';
import { createDbClient } from '../services/api/src/db/client.js';
import { runMigrations } from '../services/api/src/db/migrate.js';
import { SEED_IDS, seedDatabase } from '../services/api/src/db/seed.js';
import { createApp } from '../services/api/src/app.js';
import { signWebhookPayload } from '../services/api/src/utils/crypto.js';

async function runCapstoneChallenge() {
  const cfg = loadConfig({
    NODE_ENV: 'test',
    APP_ENV: 'test',
    DB_DRIVER: 'pglite',
    PGLITE_DATA_DIR: 'memory://',
    REDIS_MODE: 'memory',
    WEBHOOK_SIGNING_SECRET: 'capstone-secret-key-2026',
  });

  const db = createDbClient(cfg);
  await runMigrations(db);
  await seedDatabase(db);
  const { app, ledger } = createApp(db, cfg);

  const login = async (email: string) => {
    const res = await request(app).post('/api/v1/auth/login').send({ email, password: 'FinCoreDemo!2026' });
    return res.body.data.accessToken as string;
  };

  const aliceToken = await login('alice@fincore.sim');
  const financeToken = await login('finance@fincore.sim');

  // 1. Concurrent transfers race on fresh $1,000 customer account
  const reg = await request(app).post('/api/v1/auth/register').send({
    email: 'racer@fincore.sim',
    fullName: 'Race Tester',
    password: 'StrongPassword!99',
    phone: '+1-555-0111',
    transactionPin: '1234',
  });
  const racerToken = reg.body.data.accessToken as string;
  const wallets = await request(app).get('/api/v1/wallets').set('Authorization', `Bearer ${racerToken}`);
  const racerAccId = wallets.body.data.wallets[0].accountId as string;

  const raceResults = await Promise.all(
    Array.from({ length: 6 }, (_, i) =>
      request(app)
        .post('/api/v1/transfers')
        .set('Authorization', `Bearer ${racerToken}`)
        .set('Idempotency-Key', `cap-race-${i}`)
        .send({
          sourceAccountId: racerAccId,
          destinationAccountNumber: 'FC-USD-10000003',
          amount: '450.00',
        })
    )
  );
  const raceSettled = raceResults.filter((r) => r.status === 201).length;
  const raceRejected = raceResults.filter((r) => r.status === 422).length;

  // 2. Duplicate payment webhooks
  const pi = await request(app)
    .post('/api/v1/payment-intents')
    .set('Authorization', `Bearer ${aliceToken}`)
    .send({ walletAccountId: SEED_IDS.ACC_ALICE_USD, amount: '200.00', currency: 'USD' });
  const whPayload = {
    eventId: 'evt_capstone_dup_1',
    eventType: 'payment_intent.succeeded',
    providerIntentId: pi.body.data.paymentIntent.provider_intent_id,
    amount: '200.00',
    currency: 'USD',
  };
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = `v1=${signWebhookPayload(ts, JSON.stringify(whPayload), cfg.WEBHOOK_SIGNING_SECRET)}`;
  const wh1 = await request(app).post('/api/v1/webhooks/simulated-pay').set('x-webhook-timestamp', ts).set('x-webhook-signature', sig).send(whPayload);
  const wh2 = await request(app).post('/api/v1/webhooks/simulated-pay').set('x-webhook-timestamp', ts).set('x-webhook-signature', sig).send(whPayload);

  // 3. Failed settlement with hold release
  const failTx = await request(app)
    .post('/api/v1/transfers')
    .set('Authorization', `Bearer ${aliceToken}`)
    .set('Idempotency-Key', 'cap-failed-settle-1')
    .send({
      sourceAccountId: SEED_IDS.ACC_ALICE_USD,
      destinationAccountNumber: 'FC-USD-10000003',
      amount: '150.00',
      simulateSettlementFailure: true,
    });

  // 4. Settled transfer followed by sensitive reauth reversal
  const goodTx = await request(app)
    .post('/api/v1/transfers')
    .set('Authorization', `Bearer ${aliceToken}`)
    .set('Idempotency-Key', 'cap-to-reverse-1')
    .send({
      sourceAccountId: SEED_IDS.ACC_ALICE_USD,
      destinationAccountNumber: 'FC-USD-10000003',
      amount: '90.00',
    });
  await request(app).post('/api/v1/auth/reauth').set('Authorization', `Bearer ${financeToken}`).send({ password: 'FinCoreDemo!2026' });
  const rev = await request(app)
    .post(`/api/v1/transfers/${goodTx.body.data.transaction.id}/reverse`)
    .set('Authorization', `Bearer ${financeToken}`)
    .send({ reason: 'Capstone reversal verification' });

  const invariant = await ledger.verifyGlobalInvariant();
  await db.close();

  const summary = {
    capstoneChallenge: 'PASSED',
    concurrentTransfers: { attempted: 6, settled: raceSettled, rejectedInsufficientFunds: raceRejected },
    duplicateWebhook: { first: wh1.body.data.status, second: wh2.body.data.status, deduplicated: wh2.body.data.deduplicated },
    failedSettlement: { status: failTx.body.data.transaction.status },
    reversal: { status: rev.body.data.status, refundedAmount: rev.body.data.refundedAmount },
    ledgerInvariant: invariant,
  };

  if (!invariant.balanced || raceSettled !== 2 || !wh2.body.data.deduplicated || failTx.body.data.transaction.status !== 'FAILED') {
    throw new Error(`Capstone assertion failed: ${JSON.stringify(summary)}`);
  }

  console.log(JSON.stringify(summary, null, 2));
}

runCapstoneChallenge().catch((err) => {
  console.error(err);
  process.exit(1);
});
